export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { issueOtp, updateSendLogTwilioSid } from "@/lib/otp"
import { sendOtpTemplate } from "@/lib/whatsapp"

export async function POST(req: NextRequest) {
  try {
    const { phone, purpose = "register", role = "business_owner" } = await req.json()

    if (!phone || !/^\d{10}$/.test(phone.replace(/\s/g, ""))) {
      return NextResponse.json({ error: "Enter a valid 10-digit mobile number." }, { status: 400 })
    }

    const cleaned = phone.replace(/\s/g, "")
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null

    const result = await issueOtp({ phone: cleaned, purpose, role, ip, userAgent: ua })

    if (!result.ok) {
      const msgs: Record<string, string> = {
        throttle_phone: "Too many OTP requests. Please wait before trying again.",
        throttle_wait:  "Please wait 30 seconds before requesting another OTP.",
        throttle_ip:    "Too many requests from this network. Please try later.",
      }
      return NextResponse.json({ error: msgs[result.error] ?? "Too many requests." }, { status: 429 })
    }

    const twilioSid = await sendOtpTemplate({ phone: cleaned, code: result.code })
    await updateSendLogTwilioSid(result.challengeId, twilioSid)

    return NextResponse.json({ status: "pending" })
  } catch (err: unknown) {
    console.error("[OTP/send]", err)
    const message = err instanceof Error ? err.message : "Failed to send OTP."
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
