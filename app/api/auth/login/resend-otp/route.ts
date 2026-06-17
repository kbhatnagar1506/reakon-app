export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { issueOtp, updateSendLogTwilioSid } from "@/lib/otp"
import { sendOtpTemplate } from "@/lib/whatsapp"
import { createServerClient } from "@/lib/supabase/server"

export async function POST(req: NextRequest) {
  try {
    const { userId } = await req.json()

    if (!userId) {
      return NextResponse.json({ error: "Missing userId." }, { status: 400 })
    }

    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null
    const supabase = createServerClient()

    const { data: user } = await supabase
      .from("users")
      .select("id, phone, role, status")
      .eq("id", userId)
      .single()

    if (!user || !user.phone || user.status !== "active") {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 })
    }

    const result = await issueOtp({
      phone: user.phone,
      purpose: "login",
      role: user.role as "business_owner" | "ca",
      ip,
      userAgent: ua,
    })

    if (!result.ok) {
      const msgs: Record<string, string> = {
        throttle_phone: "Too many OTP requests. Please wait before trying again.",
        throttle_wait:  "Please wait 30 seconds before requesting another OTP.",
        throttle_ip:    "Too many requests from this network. Please try later.",
      }
      return NextResponse.json({ error: msgs[result.error] ?? "Too many requests." }, { status: 429 })
    }

    const twilioSid = await sendOtpTemplate({ phone: user.phone, code: result.code })
    await updateSendLogTwilioSid(result.challengeId, twilioSid)

    return NextResponse.json({ status: "pending" })
  } catch (err: unknown) {
    console.error("[auth/login/resend-otp]", err)
    return NextResponse.json({ error: "Failed to resend OTP." }, { status: 500 })
  }
}
