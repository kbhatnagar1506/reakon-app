export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { verifyPassword, needsRehash, hashPassword } from "@/lib/argon2"
import { createSession, isDeviceTrusted } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { issueOtp, updateSendLogTwilioSid } from "@/lib/otp"
import { sendOtpTemplate } from "@/lib/whatsapp"
import { rateLimit } from "@/lib/ratelimit"
import { clientIpFrom } from "@/lib/gst/request-ip"
import { verifyTurnstile } from "@/lib/turnstile"

export async function POST(req: NextRequest) {
  try {
    const { email, password, turnstileToken } = await req.json()

    // Public, unauthenticated credential-check endpoint — throttle per client IP
    // before touching the DB to blunt brute-force / credential-stuffing attempts.
    const clientIp = clientIpFrom(req) ?? "unknown"
    if (!rateLimit(`auth-login:${clientIp}`, 10, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    // CAPTCHA gate — proof-of-human before any credential check, so a bot can't run a
    // password-stuffing sweep against this endpoint even under the per-IP throttle.
    // No-op when TURNSTILE_SECRET_KEY isn't configured.
    if (!(await verifyTurnstile(turnstileToken, clientIp === "unknown" ? null : clientIp))) {
      return NextResponse.json({ error: "Verification failed — please try again." }, { status: 400 })
    }

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 })
    }

    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null
    const supabase = createServerClient()

    const { data: user } = await supabase
      .from("users")
      .select("id, email, name, role, status, password_hash, phone")
      .eq("email", email.toLowerCase().trim())
      .is("deleted_at", null)   // a deleted account can't log back in
      .maybeSingle()

    const INVALID = "Incorrect email or password."
    if (!user || !user.password_hash) {
      return NextResponse.json({ error: INVALID }, { status: 401 })
    }
    if (user.status === "suspended" || user.status === "deleted") {
      return NextResponse.json({ error: "This account is not active. Please contact support." }, { status: 403 })
    }

    const valid = await verifyPassword(user.password_hash, password)
    if (!valid) {
      return NextResponse.json({ error: INVALID }, { status: 401 })
    }

    if (await needsRehash(user.password_hash)) {
      const newHash = await hashPassword(password)
      await supabase.from("users").update({ password_hash: newHash }).eq("id", user.id)
    }

    // Trusted device check — skip MFA if this device is recognized
    const deviceToken = req.cookies.get("reakon_device")?.value
    const trusted = await isDeviceTrusted(user.id, deviceToken)

    if (trusted || !user.phone) {
      // Trusted device OR no phone on record → direct session (no MFA)
      await supabase.from("users").update({ last_login_at: new Date().toISOString() }).eq("id", user.id)
      const res = NextResponse.json({ status: "ok", user: { id: user.id, email: user.email, name: user.name, role: user.role } })
      await createSession(user.id, "password", ip, ua, res)
      return res
    }

    // Not a trusted device — issue WhatsApp OTP for MFA
    const otpResult = await issueOtp({
      phone: user.phone,
      purpose: "login",
      role: user.role as "business_owner" | "ca",
      ip,
      userAgent: ua,
    })

    if (otpResult.ok) {
      const twilioSid = await sendOtpTemplate({ phone: user.phone, code: otpResult.code })
      await updateSendLogTwilioSid(otpResult.challengeId, twilioSid)
    }

    const masked = user.phone.slice(0, 2) + "****" + user.phone.slice(-4)
    return NextResponse.json({ status: "needs_otp", userId: user.id, phone_masked: masked })
  } catch (err: unknown) {
    console.error("[auth/login]", err)
    return NextResponse.json({ error: "Login failed." }, { status: 500 })
  }
}
