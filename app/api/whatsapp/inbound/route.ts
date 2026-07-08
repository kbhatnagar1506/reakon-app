export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import twilio from "twilio"
import { logInbound, sendMessage } from "@/lib/whatsapp"
import { saveDocument } from "@/lib/storage"
import { createServerClient } from "@/lib/supabase/server"
import {
  extractDocumentFields,
  saveExtraction,
  saveItcVerdict,
  markExtractionFailed,
  findDuplicateExtraction,
} from "@/lib/extract"
import { classifyItc } from "@/lib/itc/engine"
import { scheduleReconcile } from "@/lib/gst/reconcile"
import { buildItcMessages, LOW_CONFIDENCE_MESSAGE } from "@/lib/itc/messages"
import { pickFollowUp, markFollowupSent } from "@/lib/itc/followups"
import { setPendingAction } from "@/lib/followups/state"
import { handlePendingReply } from "@/lib/followups/replies"
import { bumpIngestWindow, armBatchFlush, BURST_THRESHOLD } from "@/lib/followups/batch"
import { getProvider, type GstinStatus } from "@/lib/gst"
import { fetchConversationHistory } from "@/lib/assistant"
import { runAgent } from "@/lib/agent/loop"
import { handleVendorReply } from "@/lib/gst/recovery"
import { buildImsDigestForUser } from "@/lib/gst/ims-whatsapp"

const { validateRequest } = twilio

const TWIML_OK = new NextResponse("<?xml version='1.0'?><Response></Response>", {
  status: 200,
  headers: { "Content-Type": "text/xml" },
})

// MIME types Gemini can read inline (TIFF is not supported by Gemini vision).
const EXTRACTABLE = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
])

/** Live vendor-GSTIN registration check. Fail-open: any error/timeout → "Unknown"
 *  so a WhiteBooks blip never blocks or delays Message 2. */
async function checkVendorGstinStatus(gstin: string): Promise<GstinStatus> {
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("gstin check timeout")), 6000)
    })
    try {
      const res = await Promise.race([getProvider().searchGstin(gstin), timeout])
      return res.status
    } finally {
      if (timer) clearTimeout(timer)
    }
  } catch (e) {
    console.error("[itc] vendor GSTIN check failed:", e instanceof Error ? e.message : e)
    return "Unknown"
  }
}

/** Is the user's own GST account connected and live? (controls the claimable copy) */
async function isGstConnected(userId: string): Promise<boolean> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gst_credentials")
    .select("status, token_expires_at")
    .eq("user_id", userId)
    .maybeSingle()
  if (!data || data.status !== "active") return false
  return !data.token_expires_at || new Date(data.token_expires_at).getTime() > Date.now()
}

/** Fire-and-forget extraction + ITC verdict pipeline. Never throws — errors sent to user via WhatsApp.
 *  When `hold` is set (batch mode), the verdict is still extracted/classified/persisted, but no
 *  per-doc message is sent — the batch flush sends one summary instead. The live GSTIN check is
 *  skipped under hold to avoid hammering WhiteBooks during a bulk dump. */
function runExtractionAsync(opts: {
  documentId: string
  userId: string
  phone: string   // 10-digit local
  bytes: Buffer
  mimeType: string
  userGstin: string | null
  hold?: boolean
}) {
  const { documentId, userId, phone, bytes, mimeType, userGstin, hold } = opts
  const tag = `[whatsapp/extract] doc=${documentId}`
  const t0 = Date.now()
  ;(async () => {
    try {
      console.log(`${tag} start mime=${mimeType} bytes=${bytes.length} hold=${!!hold} userGstin=${userGstin ?? "none"}`)

      const result = await extractDocumentFields({ bytes, mimeType, userGstin })
      await saveExtraction({ documentId, userId, result })

      console.log(
        `${tag} extracted in ${Date.now() - t0}ms — type=${result.document_type} dir=${result.direction} ` +
        `conf=${result.confidence} needs_review=${result.needs_review}` +
        `${result.review_reason ? ` reason=${result.review_reason}` : ""} ` +
        `vendor="${result.vendor_name ?? "?"}" vgstin=${result.vendor_gstin ?? "none"} ` +
        `inv=${result.invoice_number ?? "?"} total=${result.total_amount ?? "?"} model=${result.model}`,
      )

      // Don't run the ITC verdict on figures we don't trust — ask for a clearer copy.
      if (result.needs_review) {
        console.warn(`${tag} BOUNCED — needs_review (${result.review_reason}); ${hold ? "batch: no msg" : "sent LOW_CONFIDENCE_MESSAGE"}`)
        if (!hold) await sendMessage({ phone, body: LOW_CONFIDENCE_MESSAGE, userId })
        return
      }

      // Run the ITC decision engine BEFORE Message 2: the user gets the verdict
      // (blocked / claimable / GSTIN issue / RCM / duplicate) without having to ask.
      const duplicateOfDocId = await findDuplicateExtraction({ userId, documentId, result })
      const verdict = await classifyItc(result, {
        isDuplicate: !!duplicateOfDocId,
        checkGstinStatus: hold ? undefined : checkVendorGstinStatus,
      })
      await saveItcVerdict({ documentId, result, verdict })
      console.log(`${tag} verdict=${verdict.scenario}${verdict.category ? ` cat=${verdict.category.key}` : ""}${duplicateOfDocId ? ` dupOf=${duplicateOfDocId}` : ""}`)

      // A new purchase bill changes the reconciliation picture → re-match soon.
      // Debounced (coalesces a bulk dump into one run) and mutex-safe. Skip sales
      // receipts and duplicates (they don't reconcile). Backstopped by the daily cron.
      if (result.direction !== "sales" && verdict.scenario !== "duplicate") {
        scheduleReconcile(userId, "new bill")
      }

      // Batch mode: the summary covers this doc — no per-doc message or offer.
      if (hold) { console.log(`${tag} batch hold — no per-doc message`); return }

      const gstConnected = await isGstConnected(userId)
      const { message2 } = buildItcMessages(result, verdict, { gstConnected })
      const followUp = await pickFollowUp({ result, verdict, userId, gstConnected, duplicateOfDocId })

      await sendMessage({ phone, body: message2, userId })
      if (followUp) {
        if (followUp.message3) await sendMessage({ phone, body: followUp.message3, userId })
        await setPendingAction(userId, {
          action_type: followUp.action,
          document_id: documentId,
          payload: followUp.payload,
        })
        if (followUp.isValueHook) await markFollowupSent(userId, followUp.action)
      }
      console.log(`${tag} sent message2${followUp?.message3 ? "+message3" : ""}${followUp ? ` followup=${followUp.action}` : ""} — total ${Date.now() - t0}ms`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`${tag} FAILED after ${Date.now() - t0}ms:`, msg, err instanceof Error ? err.stack : "")
      await markExtractionFailed({ documentId, userId, error: msg })
      // In batch mode the summary reports unreadable docs; don't spam per-doc.
      if (!hold) {
        await sendMessage({
          phone,
          body: LOW_CONFIDENCE_MESSAGE,
          userId,
        }).catch(() => {})
      }
    }
  })()
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const params = new URLSearchParams(rawBody)
    const body = Object.fromEntries(params.entries())

    // Verify Twilio signature — reject anything not from Twilio
    const signature = req.headers.get("x-twilio-signature") ?? ""
    const url = process.env.TWILIO_WEBHOOK_BASE_URL + "/api/whatsapp/inbound"
    if (!validateRequest(process.env.TWILIO_AUTH_TOKEN!, signature, url, body)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const from    = body["From"] ?? ""         // whatsapp:+91xxxxxxxxxx
    const msgSid  = body["MessageSid"] ?? ""
    const msgBody = body["Body"] ?? null
    const numMedia = parseInt(body["NumMedia"] ?? "0", 10)

    const waPhone    = from.replace(/^whatsapp:/i, "")
    const localPhone = waPhone.replace(/^\+91/, "")

    // Gate: only registered, active, phone-verified users can interact
    const supabase = createServerClient()
    const { data: user } = await supabase
      .from("users")
      .select("id, status, phone_verified, gstin")
      .eq("phone", localPhone)
      .is("deleted_at", null)   // a deleted account must not keep processing WhatsApp bills
      .maybeSingle()

    if (!user || user.status !== "active" || !user.phone_verified) {
      // Not a registered user — but it may be a VENDOR replying to a filing
      // reminder we sent. Route that to the recovery loop before the signup pitch.
      const vendorReply = await handleVendorReply({ fromWaPhone: waPhone, body: msgBody }).catch(() => ({ handled: false }))
      if (vendorReply.handled) return TWIML_OK

      await sendMessage({
        phone: localPhone,
        body: "Hi! 👋 Thanks for reaching out to Reakon.\n\nIt looks like you don't have an account with us yet. To start protecting your GST credit and chasing receivables, sign up here:\n👉 https://reakon-auth-82d7cb8eea61.herokuapp.com\n\nTakes less than a minute. We'll be right here when you're done! 🚀",
      })
      return TWIML_OK
    }

    // Log the inbound message
    const messageId = await logInbound({
      twilioSid: msgSid,
      fromPhone: from,
      body: msgBody,
      numMedia,
      userId: user.id,
      rawPayload: body as Record<string, unknown>,
    })

    // Store each media attachment (bills, invoices, PDFs)
    const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")

    for (let i = 0; i < numMedia; i++) {
      const mediaUrl  = body[`MediaUrl${i}`]
      const mediaType = (body[`MediaContentType${i}`] ?? "").split(";")[0].trim()
      if (!mediaUrl) continue

      // Skip known noise before downloading — blocklist only.
      // Office documents (xlsx/docx) sometimes arrive as application/octet-stream
      // from Twilio, so we cannot use an allowlist here; magic-byte sniffing in
      // saveDocument is the authoritative type check after download.
      const SKIP = new Set(["image/webp", "image/gif", "image/heic", "image/bmp"])
      if (mediaType.startsWith("audio/") || mediaType.startsWith("video/") || SKIP.has(mediaType)) {
        console.log(`[whatsapp/inbound] skipped non-document: ${mediaType}`)
        continue
      }

      const mediaRes = await fetch(mediaUrl, { headers: { Authorization: `Basic ${auth}` } })
      if (!mediaRes.ok) {
        console.error(`[whatsapp/inbound] media fetch failed: ${mediaRes.status}`)
        continue
      }

      const rawBytes = await mediaRes.arrayBuffer()
      const bytes    = new Uint8Array(rawBytes)
      const filename = mediaUrl.split("/").pop()?.split("?")[0] ?? `media-${i}`

      let documentId: string | null = null
      let realMime: string | null = null

      try {
        const saved = await saveDocument({
          userId: user.id,
          messageId,
          bytes,
          filename,
          declaredMime: mediaType,
          source: "whatsapp",
        })
        documentId = saved.documentId

        // Determine the sniffed MIME from the DB row
        const { data: docRow } = await supabase
          .from("documents")
          .select("mime_type")
          .eq("id", documentId)
          .single()
        realMime = docRow?.mime_type ?? null
      } catch (e) {
        console.error(`[whatsapp/inbound] saveDocument failed for media ${i}:`, e)
        continue
      }

      // Burst detection: docs 1..BURST get an instant ack + individual verdict;
      // past that we send ONE "batch incoming" notice and hold the rest for a
      // single summary, so a 250-invoice dump isn't 250 notifications.
      if (documentId && realMime && EXTRACTABLE.has(realMime)) {
        const { docCount } = await bumpIngestWindow(user.id)
        const hold = docCount > BURST_THRESHOLD

        if (!hold) {
          // Message 1: instant ack (before Gemini runs) so the user never sits in
          // silence while extraction takes 10-30s.
          await sendMessage({
            phone: localPhone,
            body: "✅ Got it. Reading your bill now...",
            userId: user.id,
          })
        } else if (docCount === BURST_THRESHOLD + 1) {
          // Exactly one webhook sees the threshold crossing (atomic count) — notice once.
          await sendMessage({
            phone: localPhone,
            body: "📥 Got a batch — I'll read these and send one summary when you're done.",
            userId: user.id,
          })
        }
        if (hold) armBatchFlush(user.id, localPhone)

        runExtractionAsync({
          documentId,
          userId: user.id,
          phone: localPhone,
          bytes: Buffer.from(rawBytes),
          mimeType: realMime,
          userGstin: user.gstin ?? null,
          hold,
        })
      } else if (documentId) {
        // Saved but can't extract (XLSX, DOCX, etc.) — just ack
        await sendMessage({
          phone: localPhone,
          body: "Got your file! 📎 It's saved in your Reakon documents. For GST field extraction, try sending a PDF or a photo of the invoice.",
          userId: user.id,
        })
      }
    }

    // Any message with text — including a CAPTION on a bill photo ("Is this
    // claimable? GSTIN looks odd") — goes through the reply/keyword/agent
    // pipeline. Previously gated on numMedia===0, which silently dropped every
    // captioned question. Empty bodies (pure-media, no caption) are ignored.
    if (msgBody?.trim()) {
      ;(async () => {
        try {
          const text = msgBody.trim()

          // Is this a reply to an offer we sent? If so, execute it and stop.
          const actionReply = await handlePendingReply({ userId: user.id, text })
          if (actionReply) {
            await sendMessage({ phone: localPhone, body: actionReply, userId: user.id })
            return
          }

          // On-demand IMS digest — triggered by the template notification ("reply LIST")
          // or any time the user wants to see pending invoices.
          if (/^(list|ims|invoices?)$/i.test(text.trim())) {
            const digestBody = await buildImsDigestForUser(user.id)
            await sendMessage({ phone: localPhone, body: digestBody, userId: user.id })
            return
          }

          const history = await fetchConversationHistory(user.id)
          const reply   = await runAgent({
            question: text,
            userId:   user.id,
            history,
          })
          await sendMessage({ phone: localPhone, body: reply, userId: user.id })
        } catch (err) {
          console.error("[assistant] failed:", err)
          await sendMessage({
            phone:  localPhone,
            body:   "Sorry, something went wrong on my end. Please try again in a moment.",
            userId: user.id,
          }).catch(() => {})
        }
      })()
    }

    return TWIML_OK
  } catch (err: unknown) {
    console.error("[whatsapp/inbound]", err)
    return TWIML_OK // Always 200 so Twilio doesn't retry
  }
}
