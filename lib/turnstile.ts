// Cloudflare Turnstile server-side verification — gates the WhatsApp OTP-send flow
// (both login and register purposes share app/api/otp/send/route.ts), since every
// send costs a real Twilio message and only phone+IP throttling guarded it before.
//
// Symmetric with the client widget (app/_components/Turnstile.tsx): if
// TURNSTILE_SECRET_KEY isn't configured, this treats the feature as OFF (passes
// through) rather than locking everyone out — the existing rate limiting stays the
// real backstop either way. Once configured, a MISSING token is a hard reject: that's
// exactly the case of a script hitting the API directly, bypassing the widget the UI
// would otherwise have shown.

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

export async function verifyTurnstile(token: string | null | undefined, remoteIp?: string | null): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) return true // not configured — feature inactive, don't block real users
  if (!token) return false // configured but no token submitted — reject

  try {
    const body = new URLSearchParams({ secret, response: token })
    if (remoteIp) body.set("remoteip", remoteIp)

    const res = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    })
    const data = (await res.json()) as { success?: boolean }
    return data.success === true
  } catch (e) {
    // Cloudflare's verify endpoint being unreachable shouldn't be the reason a real
    // user can't sign in — fail open here, same as "not configured".
    console.error("[turnstile] verify request failed:", e instanceof Error ? e.message : e)
    return true
  }
}
