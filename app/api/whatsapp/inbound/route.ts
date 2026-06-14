export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import twilio from "twilio"
import { logInbound } from "@/lib/whatsapp"
import { saveDocument } from "@/lib/storage"
import { createServerClient } from "@/lib/supabase/server"

const { validateRequest } = twilio

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const params = new URLSearchParams(rawBody)
    const body = Object.fromEntries(params.entries())

    // Verify Twilio signature to reject forgeries
    const signature = req.headers.get("x-twilio-signature") ?? ""
    const url = process.env.TWILIO_WEBHOOK_BASE_URL + "/api/whatsapp/inbound"
    const authToken = process.env.TWILIO_API_KEY_SECRET!

    if (!validateRequest(authToken, signature, url, body)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const from = body["From"] ?? ""       // whatsapp:+91...
    const msgSid = body["MessageSid"] ?? ""
    const msgBody = body["Body"] ?? null
    const numMedia = parseInt(body["NumMedia"] ?? "0", 10)

    // Resolve user by phone (optional — null for unknown senders)
    const waPhone = from.replace(/^whatsapp:/i, "")
    const localPhone = waPhone.replace(/^\+91/, "")
    const supabase = createServerClient()
    const { data: user } = await supabase
      .from("users")
      .select("id")
      .eq("phone", localPhone)
      .single()

    const messageId = await logInbound({
      twilioSid: msgSid,
      fromPhone: from,
      body: msgBody,
      numMedia,
      userId: user?.id ?? null,
      rawPayload: body as Record<string, unknown>,
    })

    // Process each media attachment
    for (let i = 0; i < numMedia; i++) {
      const mediaUrl  = body[`MediaUrl${i}`]
      const mediaType = body[`MediaContentType${i}`]
      if (!mediaUrl) continue

      // Fetch bytes server-side with Twilio Basic Auth
      const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_API_KEY_SECRET}`).toString("base64")
      const mediaRes = await fetch(mediaUrl, { headers: { Authorization: `Basic ${auth}` } })
      if (!mediaRes.ok) {
        console.error(`[whatsapp/inbound] media fetch failed: ${mediaRes.status} ${mediaUrl}`)
        continue
      }

      const bytes = new Uint8Array(await mediaRes.arrayBuffer())
      const filename = mediaUrl.split("/").pop()?.split("?")[0] ?? `media-${i}`

      try {
        await saveDocument({
          userId: user?.id ?? "unknown",
          messageId,
          bytes,
          filename,
          declaredMime: mediaType,
          source: "whatsapp",
        })
      } catch (e) {
        console.error(`[whatsapp/inbound] saveDocument failed for media ${i}:`, e)
      }
    }

    return new NextResponse("<?xml version='1.0'?><Response></Response>", {
      status: 200,
      headers: { "Content-Type": "text/xml" },
    })
  } catch (err: unknown) {
    console.error("[whatsapp/inbound]", err)
    return new NextResponse("<?xml version='1.0'?><Response></Response>", {
      status: 200, // Return 200 so Twilio doesn't retry
      headers: { "Content-Type": "text/xml" },
    })
  }
}
