export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { hashPassword } from "@/lib/argon2"
import { createSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { emailToUserId } from "@/lib/user-id"
import { rateLimit } from "@/lib/ratelimit"
import { clientIpFrom } from "@/lib/gst/request-ip"

const VALID_ROLES = new Set(["business_owner", "ca"])

export async function POST(req: NextRequest) {
  try {
    const { name, email, password, role = "business_owner", consents } = await req.json()

    // Public, unauthenticated account-creation endpoint — throttle per client IP
    // before touching the DB to blunt spam / mass account creation.
    const clientIp = clientIpFrom(req) ?? "unknown"
    if (!rateLimit(`auth-register:${clientIp}`, 5, 10 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    if (!email || !password || !name) {
      return NextResponse.json({ error: "Name, email, and password are required." }, { status: 400 })
    }

    // Server-side DPDP consent gate (defense-in-depth; UI gate also enforced)
    if (!consents?.terms || !consents?.gst || !consents?.whatsapp) {
      return NextResponse.json({ error: "All three consents are required to create an account." }, { status: 400 })
    }

    if (!VALID_ROLES.has(role)) {
      return NextResponse.json({ error: "Invalid role." }, { status: 400 })
    }

    const emailLower = email.toLowerCase().trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 })
    }

    if (password.length < 8) {
      return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 })
    }

    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null

    const passwordHash = await hashPassword(password)
    const supabase = createServerClient()

    const { data: user, error } = await supabase
      .from("users")
      .insert({
        id: emailToUserId(emailLower),
        name: name.trim(),
        email: emailLower,
        password_hash: passwordHash,
        role,
        status: "active",
        email_verified: false,
      })
      .select("id, email, name, role")
      .single()

    if (error) {
      if (error.message.includes("unique") || error.code === "23505") {
        return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 })
      }
      console.error("[auth/register]", error)
      return NextResponse.json({ error: "Registration failed. Please try again." }, { status: 500 })
    }

    // DPDP consent record
    await supabase.from("consents").insert({
      user_id: user.id,
      event: "granted",
      consent_terms:    !!consents.terms,
      consent_gst_data: !!consents.gst,
      consent_whatsapp: !!consents.whatsapp,
      consent_version: "v2.0",
      notice_locale: "en-IN",
      ip_address: ip ?? null,
      user_agent: ua ?? null,
    })

    const res = NextResponse.json({ status: "created", user: { id: user.id, email: user.email, name: user.name, role: user.role } }, { status: 201 })
    await createSession(user.id, "password", ip, ua, res)
    return res
  } catch (err: unknown) {
    console.error("[auth/register]", err)
    return NextResponse.json({ error: "Registration failed." }, { status: 500 })
  }
}
