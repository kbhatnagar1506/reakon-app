export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import twilio from "twilio"
import { applyStatusCallback } from "@/lib/whatsapp"

const { validateRequest } = twilio

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const params = new URLSearchParams(rawBody)
    const body = Object.fromEntries(params.entries())

    const signature = req.headers.get("x-twilio-signature") ?? ""
    const url = process.env.TWILIO_WEBHOOK_BASE_URL + "/api/whatsapp/status"
    if (!validateRequest(process.env.TWILIO_AUTH_TOKEN!, signature, url, body)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const sid    = body["MessageSid"]
    const status = body["MessageStatus"] ?? body["SmsStatus"]
    const errorCode = body["ErrorCode"] ? parseInt(body["ErrorCode"], 10) : null
    const errorMsg  = body["ErrorMessage"] ?? null

    if (sid && status) {
      if (errorCode) {
        console.error(`[whatsapp/status] FAILED sid=${sid} status=${status} errorCode=${errorCode} errorMsg=${errorMsg}`)
      } else {
        console.log(`[whatsapp/status] sid=${sid} status=${status}`)
      }
      await applyStatusCallback({ twilioSid: sid, status, errorCode, errorMessage: errorMsg })
    }

    return new NextResponse(null, { status: 200 })
  } catch (err: unknown) {
    console.error("[whatsapp/status]", err)
    return new NextResponse(null, { status: 200 })
  }
}
