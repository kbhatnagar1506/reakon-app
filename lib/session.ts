import { randomBytes, createHash } from "crypto"
import { cache } from "react"
import { NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"

// export const runtime = "nodejs" required in all consuming routes

const COOKIE_NAME = "reakon_session"
const SESSION_TTL_DAYS = 30

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export async function createSession(
  userId: string,
  authMethod: "password" | "otp",
  ip: string | null,
  userAgent: string | null,
  res: NextResponse,
): Promise<void> {
  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000)

  const supabase = createServerClient()
  const { error } = await supabase.from("sessions").insert({
    user_id: userId,
    token_hash: tokenHash(token),
    auth_method: authMethod,
    expires_at: expiresAt.toISOString(),
    ip_address: ip ?? null,
    user_agent: userAgent ?? null,
  })

  if (error) throw new Error(`session insert failed: ${error.message}`)

  res.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
    path: "/",
  })
}

// React's per-request memoization: every /dashboard/* route calls getSession once in
// its layout.tsx AND once in its own page.tsx (no built-in way for a page to read data
// its layout already fetched), doubling this function's 3 sequential DB round-trips
// (sessions lookup + users.deleted_at check + last_used_at bump) on EVERY navigation.
// cache() de-dupes calls with the identical token within one render pass — same
// signature/behavior, purely a same-request memoization, zero behavior change for
// API routes (which only ever call it once per request anyway).
export const getSession = cache(async (token: string) => {
  const supabase = createServerClient()
  const hash = tokenHash(token)

  const { data, error } = await supabase
    .from("sessions")
    .select("id, user_id, auth_method, expires_at, revoked_at")
    .eq("token_hash", hash)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .single()

  if (error || !data) return null

  // Fail CLOSED: a deleted account has no valid session, even if a session row lingers
  // or one got minted for it. One indexed PK lookup; enforces deletion everywhere
  // getSession is used, not just the paths that separately re-check deleted_at.
  const { data: u } = await supabase.from("users").select("deleted_at").eq("id", data.user_id).maybeSingle()
  if (!u || u.deleted_at) return null

  // Bump last_used_at — non-fatal if it fails
  await supabase.from("sessions").update({ last_used_at: new Date().toISOString() }).eq("token_hash", hash)

  return data
})

export async function revokeSession(token: string, res: NextResponse): Promise<void> {
  const supabase = createServerClient()
  await supabase
    .from("sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("token_hash", tokenHash(token))

  res.cookies.set(COOKIE_NAME, "", { maxAge: 0, path: "/" })
}

const DEVICE_COOKIE = "reakon_device"
const DEVICE_TTL_DAYS = 30

export async function createTrustedDevice(userId: string, res: NextResponse): Promise<void> {
  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(Date.now() + DEVICE_TTL_DAYS * 24 * 60 * 60 * 1000)
  const supabase = createServerClient()
  const { error } = await supabase.from("trusted_devices").insert({
    user_id: userId,
    token_hash: tokenHash(token),
    expires_at: expiresAt.toISOString(),
  })
  if (error) throw new Error(`trusted_device insert failed: ${error.message}`)
  res.cookies.set(DEVICE_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: DEVICE_TTL_DAYS * 24 * 60 * 60,
    path: "/",
  })
}

export async function isDeviceTrusted(userId: string, deviceToken: string | null | undefined): Promise<boolean> {
  if (!deviceToken) return false
  const supabase = createServerClient()
  const { data } = await supabase
    .from("trusted_devices")
    .select("id")
    .eq("user_id", userId)
    .eq("token_hash", tokenHash(deviceToken))
    .gt("expires_at", new Date().toISOString())
    .single()
  return !!data
}
