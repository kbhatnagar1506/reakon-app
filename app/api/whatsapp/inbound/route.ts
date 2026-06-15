export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import twilio from "twilio"
import { logInbound, sendMessage } from "@/lib/whatsapp"
import { saveDocument, ALLOWED_MIMES } from "@/lib/storage"
import { createServerClient } from "@/lib/supabase/server"

const { validateRequest } = twilio

const TWIML_OK = new NextResponse("<?xml version='1.0'?><Response></Response>", {
  status: 200,
  headers: { "Content-Type": "text/xml" },
})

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
      .select("id, status, phone_verified")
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

      // Skip stickers, voice notes, videos, GIFs, and anything else that's not a
      // document — before downloading, to save bandwidth.
      const isAudio = mediaType.startsWith("audio/")
      const isVideo = mediaType.startsWith("video/")
      const isNonDoc = !ALLOWED_MIMES.has(mediaType)
      if (isAudio || isVideo || isNonDoc) {
        console.log(`[whatsapp/inbound] skipped non-document media type: ${mediaType}`)
        continue
      }

      const mediaRes = await fetch(mediaUrl, { headers: { Authorization: `Basic ${auth}` } })
      if (!mediaRes.ok) {
        console.error(`[whatsapp/inbound] media fetch failed: ${mediaRes.status}`)
        continue
      }

      const bytes    = new Uint8Array(await mediaRes.arrayBuffer())
      const filename = mediaUrl.split("/").pop()?.split("?")[0] ?? `media-${i}`

      try {
        await saveDocument({
          userId: user.id,
          messageId,
          bytes,
          filename,
          declaredMime: mediaType,
          source: "whatsapp",
        })
      } catch (e) {
        const msg = e instanceof Error ? e.message : ""
        if (msg === "THUMBNAIL_SKIP") {
          console.log(`[whatsapp/inbound] skipped thumbnail (${bytes.length} bytes, ${mediaType})`)
        } else {
          console.error(`[whatsapp/inbound] saveDocument failed for media ${i}:`, e)
        }
      }
    }

    return TWIML_OK
  } catch (err: unknown) {
    console.error("[whatsapp/inbound]", err)
    return TWIML_OK // Always 200 so Twilio doesn't retry
  }
}
