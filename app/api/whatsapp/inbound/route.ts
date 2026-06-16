export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import twilio from "twilio"
import { logInbound, sendMessage } from "@/lib/whatsapp"
import { saveDocument } from "@/lib/storage"
import { createServerClient } from "@/lib/supabase/server"
import {
  extractDocumentFields,
  saveExtraction,
  markExtractionFailed,
  formatExtractionMessage,
  LOW_CONFIDENCE_MESSAGE,
} from "@/lib/extract"
import { fetchConversationHistory, answerQuestion } from "@/lib/assistant"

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

/** Fire-and-forget extraction pipeline. Never throws — errors sent to user via WhatsApp. */
function runExtractionAsync(opts: {
  documentId: string
  userId: string
  phone: string   // 10-digit local
  bytes: Buffer
  mimeType: string
  userGstin: string | null
}) {
  const { documentId, userId, phone, bytes, mimeType, userGstin } = opts
  ;(async () => {
    try {
      const result = await extractDocumentFields({ bytes, mimeType, userGstin })
      await saveExtraction({ documentId, userId, result })
      // Message 2: clean receipt when confident; otherwise ask for a clearer copy
      // rather than showing figures we don't trust.
      await sendMessage({
        phone,
        body: result.needs_review ? LOW_CONFIDENCE_MESSAGE : formatExtractionMessage(result),
        userId,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[extract] document ${documentId} failed:`, msg)
      await markExtractionFailed({ documentId, userId, error: msg })
      await sendMessage({
        phone,
        body: LOW_CONFIDENCE_MESSAGE,
        userId,
      }).catch(() => {})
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
      .single()

    if (!user || user.status !== "active" || !user.phone_verified) {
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

      // Message 1: instant ack (before Gemini runs) so the user never sits in
      // silence while extraction takes 10-30s. Then kick off async extraction.
      if (documentId && realMime && EXTRACTABLE.has(realMime)) {
        await sendMessage({
          phone: localPhone,
          body: "✅ Got it. Reading your bill now...",
          userId: user.id,
        })

        runExtractionAsync({
          documentId,
          userId: user.id,
          phone: localPhone,
          bytes: Buffer.from(rawBytes),
          mimeType: realMime,
          userGstin: user.gstin ?? null,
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

    // Text-only message (no media) — hand to the Q&A assistant.
    // Ignore empty bodies (e.g. pure-media messages with no caption).
    if (numMedia === 0 && msgBody?.trim()) {
      ;(async () => {
        try {
          const history = await fetchConversationHistory(user.id)
          const reply   = await answerQuestion({
            question: msgBody.trim(),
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
