export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { verifyOtp } from "@/lib/otp"
import { createSession, createTrustedDevice } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { rateLimit } from "@/lib/ratelimit"
import { clientIpFrom } from "@/lib/gst/request-ip"

export async function POST(req: NextRequest) {
  try {
    const { userId, code, rememberDevice } = await req.json()

    // Public, unauthenticated OTP-verification endpoint — throttle per client IP
    // before touching the DB. A 6-digit OTP has limited entropy, so keep this tight.
    const clientIp = clientIpFrom(req) ?? "unknown"
    if (!rateLimit(`auth-mfa:${clientIp}`, 8, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    if (!userId || !code) {
      return NextResponse.json({ error: "Missing required fields." }, { status: 400 })
    }

    const supabase = createServerClient()
    const { data: user } = await supabase
      .from("users")
      .select("id, email, name, role, status, phone")
      .eq("id", userId)
      .single()

    if (!user || !user.phone) {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 })
    }
    if (user.status !== "active") {
      return NextResponse.json({ error: "This account is not active." }, { status: 403 })
    }

    const result = await verifyOtp(user.phone, code)
    if (!result.ok) {
      const msgs: Record<string, string> = {
        expired:   "OTP expired. Please request a new one.",
        locked:    "Too many incorrect attempts. Please request a new OTP.",
        incorrect: "Incorrect OTP. Please try again.",
      }
      return NextResponse.json({ error: msgs[result.error] ?? "Verification failed." }, { status: 400 })
    }

    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null

    await supabase.from("users").update({ last_login_at: new Date().toISOString() }).eq("id", user.id)

    const res = NextResponse.json({ status: "ok", user: { id: user.id, email: user.email, name: user.name, role: user.role } })
    await createSession(user.id, "otp", ip, ua, res)

    if (rememberDevice) {
      await createTrustedDevice(user.id, res)
    }

    return res
  } catch (err: unknown) {
    console.error("[auth/login/mfa]", err)
    return NextResponse.json({ error: "Verification failed." }, { status: 500 })
  }
}
