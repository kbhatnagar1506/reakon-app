export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { verifyPassword, needsRehash, hashPassword } from "@/lib/argon2"
import { createSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json()

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 })
    }

    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null
    const supabase = createServerClient()

    // Lookup by lowercase email via the functional index
    const { data: user } = await supabase
      .from("users")
      .select("id, email, name, role, status, password_hash, phone")
      .eq("email", email.toLowerCase().trim())
      .single()

    // Deny-by-default: no user, no password set (OTP-only account), or suspended/deleted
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

    // Opportunistic rehash if params changed
    if (await needsRehash(user.password_hash)) {
      const newHash = await hashPassword(password)
      await supabase.from("users").update({ password_hash: newHash }).eq("id", user.id)
    }

    await supabase.from("users").update({ last_login_at: new Date().toISOString() }).eq("id", user.id)

    const res = NextResponse.json({ status: "ok", user: { id: user.id, email: user.email, name: user.name, role: user.role } })
    await createSession(user.id, "password", ip, ua, res)
    return res
  } catch (err: unknown) {
    console.error("[auth/login]", err)
    return NextResponse.json({ error: "Login failed." }, { status: 500 })
  }
}
