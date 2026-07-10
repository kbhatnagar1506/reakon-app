export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { issueOtp, updateSendLogTwilioSid } from "@/lib/otp"
import { sendOtpTemplate } from "@/lib/whatsapp"
import { createServerClient } from "@/lib/supabase/server"
import { isPilotApproved, SALES_CAL_URL } from "@/lib/pilot"
import { verifyTurnstile } from "@/lib/turnstile"
import { clientIpFrom } from "@/lib/gst/request-ip"

export async function POST(req: NextRequest) {
  try {
    const { phone, purpose = "register", role = "business_owner", turnstileToken } = await req.json()

    if (!phone || !/^\d{10}$/.test(phone.replace(/\s/g, ""))) {
      return NextResponse.json({ error: "Enter a valid 10-digit mobile number." }, { status: 400 })
    }

    const cleaned = phone.replace(/\s/g, "")
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null

    // CAPTCHA gate on ACCOUNT CREATION only — login stays frictionless (an existing
    // user shouldn't have to solve a puzzle to receive a login code). Register is the
    // abuse-worthy path (mass signups); login is already guarded by the
    // account-must-exist check below + the phone/IP throttle in issueOtp. No-op when
    // TURNSTILE_SECRET_KEY isn't configured.
    if (purpose === "register" && !(await verifyTurnstile(turnstileToken, clientIpFrom(req) ?? ip))) {
      return NextResponse.json({ error: "Verification failed — please try again." }, { status: 400 })
    }

    const supabase = createServerClient()

    if (purpose === "register") {
      // DELETED-ACCOUNT guard: a deleted account lingers soft-deleted (deleted_at set)
      // until the purge cron removes it. Don't send a re-registration OTP to it — it's
      // blocked at verify too, and sending would look like the account isn't deleted.
      const { data: prior } = await supabase
        .from("users").select("id").eq("phone", cleaned).not("deleted_at", "is", null).maybeSingle()
      if (prior) {
        return NextResponse.json({ error: "This account was deleted and can't be re-registered." }, { status: 409 })
      }
      // PILOT gate: signup is invite-only. Don't issue/send a registration OTP to a
      // number that hasn't been approved — route them to book a sales call instead.
      if (!isPilotApproved(cleaned)) {
        return NextResponse.json(
          { error: "Reakon is invite-only during our pilot. Book a call and we'll set you up.", action: "contact_sales", salesUrl: SALES_CAL_URL },
          { status: 403 },
        )
      }
    }

    // LOGIN gate: only send a WhatsApp OTP to a number that has a LIVE account. The
    // deleted_at filter is what makes a deleted account stop receiving login OTPs while
    // its soft-deleted row still exists (pre-purge). Also avoids burning a WhatsApp
    // send / OTP-bombing on unregistered numbers.
    if (purpose === "login") {
      const { data: existing } = await supabase
        .from("users")
        .select("id")
        .eq("phone", cleaned)
        .is("deleted_at", null)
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
