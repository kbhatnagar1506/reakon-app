import { randomInt } from "crypto"
import { hashOtp, verifyOtp as argon2VerifyOtp } from "@/lib/argon2"
import { createServerClient } from "@/lib/supabase/server"

// export const runtime = "nodejs" required in all consuming routes

type Purpose = "login" | "register" | "verify"
type Role = "business_owner" | "ca"

export type IssueOtpResult =
  | { ok: true; code: string; challengeId: string }
  | { ok: false; error: "throttle_phone" | "throttle_wait" | "throttle_ip"; retryAfterSeconds?: number }

export type VerifyOtpResult =
  | { ok: true; role: Role; purpose: Purpose }
  | { ok: false; error: "expired" | "locked" | "incorrect" }

function singleIp(forwardedFor: string | null): string | null {
  if (!forwardedFor) return null
  return forwardedFor.split(",")[0].trim() || null
}

export async function issueOtp(opts: {
  phone: string
  purpose: Purpose
  role: Role
  ip: string | null
  userAgent: string | null
}): Promise<IssueOtpResult> {
  const { phone, purpose, role, ip, userAgent } = opts
  const supabase = createServerClient()

  // INSERT otp_send_log — the BEFORE INSERT trigger enforce_otp_send_throttle
  // DB-enforces the 30s gap + 5/phone/hr + 20/IP/hr limits. On violation it
  // raises a Postgres exception with errcode check_violation which Supabase
  // surfaces as a 42P02 / P0001 error. Catch and map to 429.
  const { error: logError } = await supabase.from("otp_send_log").insert({
    phone,
    purpose,
    ip_address: ip ?? null,
    user_agent: userAgent ?? null,
  })

  if (logError) {
    const msg = logError.message ?? ""
    if (msg.includes("too many OTP sends for this phone")) return { ok: false, error: "throttle_phone" }
    if (msg.includes("please wait before requesting")) return { ok: false, error: "throttle_wait", retryAfterSeconds: 30 }
    if (msg.includes("too many OTP sends from this IP")) return { ok: false, error: "throttle_ip" }
    throw new Error(`otp_send_log insert failed: ${logError.message}`)
  }

  // Invalidate any existing live challenge for this phone (partial unique index
  // otp_live_per_phone_idx allows only one row with consumed_at IS NULL per phone).
  await supabase
    .from("otp_challenges")
    .update({ consumed_at: new Date().toISOString(), expires_at: new Date().toISOString() })
    .eq("phone", phone)
    .is("consumed_at", null)

  // Generate + hash OTP
  const code = String(randomInt(100000, 999999))
  const otpHash = await hashOtp(code)
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000) // 10 minutes

  const { data: challenge, error: insertError } = await supabase
    .from("otp_challenges")
    .insert({
      phone,
      otp_hash: otpHash,
      purpose,
      role,
      expires_at: expiresAt.toISOString(),
      ip_address: ip ?? null,
      user_agent: userAgent ?? null,
    })
    .select("id")
    .single()

  if (insertError || !challenge) throw new Error(`otp_challenges insert failed: ${insertError?.message}`)

  return { ok: true, code, challengeId: challenge.id }
}

export async function updateSendLogTwilioSid(challengeId: string, twilioSid: string): Promise<void> {
  // Back-fill the Twilio SID into the most recent otp_send_log row for this challenge.
  // Best-effort; non-fatal.
  const supabase = createServerClient()
  const { data: ch } = await supabase
    .from("otp_challenges")
    .select("phone, created_at")
    .eq("id", challengeId)
    .single()
  if (!ch) return
  await supabase
    .from("otp_send_log")
    .update({ twilio_sid: twilioSid })
    .eq("phone", ch.phone)
    .order("created_at", { ascending: false })
    .limit(1)
}

export async function verifyOtp(phone: string, code: string): Promise<VerifyOtpResult> {
  const supabase = createServerClient()

  // Find the live challenge (only one can exist due to partial unique index).
  const { data: challenge, error } = await supabase
    .from("otp_challenges")
    .select("id, otp_hash, attempts, max_attempts, expires_at, consumed_at, role, purpose")
    .eq("phone", phone)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .single()

  if (error || !challenge) return { ok: false, error: "expired" }

  // Atomic attempt increment — guards against concurrent brute-force.
  // Returns no row if already at/beyond max_attempts.
  const { data: bumped } = await supabase
    .from("otp_challenges")
    .update({ attempts: (challenge.attempts ?? 0) + 1 })
    .eq("id", challenge.id)
    .lt("attempts", challenge.max_attempts)
    .select("attempts")
    .single()

  if (!bumped) return { ok: false, error: "locked" }

  const matches = await argon2VerifyOtp(challenge.otp_hash, code.trim())
  if (!matches) return { ok: false, error: "incorrect" }

  // Mark consumed — single-use race guard (IS NULL ensures idempotency).
  await supabase
    .from("otp_challenges")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", challenge.id)
    .is("consumed_at", null)

  return {
    ok: true,
    role: challenge.role as Role,
    purpose: challenge.purpose as Purpose,
  }
}
