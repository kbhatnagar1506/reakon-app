export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { issueOtp, updateSendLogTwilioSid } from "@/lib/otp"
import { sendOtpTemplate } from "@/lib/whatsapp"
import { createServerClient } from "@/lib/supabase/server"
import { isPilotApproved, SALES_CAL_URL } from "@/lib/pilot"

export async function POST(req: NextRequest) {
  try {
    const { phone, purpose = "register", role = "business_owner" } = await req.json()

    if (!phone || !/^\d{10}$/.test(phone.replace(/\s/g, ""))) {
      return NextResponse.json({ error: "Enter a valid 10-digit mobile number." }, { status: 400 })
    }

    const cleaned = phone.replace(/\s/g, "")
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null

    // PILOT gate: signup is invite-only. Don't issue/send a registration OTP to a
    // number that hasn't been approved — route them to book a sales call instead.
    // (Enforced again at verify; this also stops OTP sends to non-approved numbers.)
    if (purpose === "register" && !isPilotApproved(cleaned)) {
      return NextResponse.json(
        { error: "Reakon is invite-only during our pilot. Book a call and we'll set you up.", action: "contact_sales", salesUrl: SALES_CAL_URL },
        { status: 403 },
      )
    }

    // LOGIN gate: only send a WhatsApp OTP to a number that actually has an account.
    // Without this, every sign-in attempt with any number burns a real WhatsApp
    // template send (cost + an OTP-bombing surface) and the "no account" message
    // only surfaces one step later at verify. This mirrors the verify-time 404 so
    // the flow tells the user up-front. (Registration intentionally still sends to
    // new numbers — that's the point of signup.)
    if (purpose === "login") {
      const supabase = createServerClient()
      const { data: existing } = await supabase
        .from("users")
        .select("id")
        .eq("phone", cleaned)
        .maybeSingle()
      if (!existing) {
        return NextResponse.json(
          { error: "No account found for this number. Please sign up first.", action: "register" },
          { status: 404 },
        )
      }
    }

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
