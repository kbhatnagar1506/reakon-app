export const runtime = "nodejs"

// Owner-side attribution: the business owner submits their CA's referral code to
// REQUEST a link (the CA must approve it before it grants access / payout). Session-
// authed, and rate-limited so the endpoint can't be used to enumerate live CA codes.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { requestCaLink } from "@/lib/ca/portal"
import { rateLimit } from "@/lib/ratelimit"

export async function POST(req: NextRequest) {
  const token = req.cookies.get("reakon_session")?.value
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const session = await getSession(token)
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // Throttle code attempts per user — an authenticated user shouldn't be able to
  // brute-force the RKN-CA-XXXXX space (each code is a bearer credential).
  if (!rateLimit(`ca-link:${session.user_id}`, 8, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many attempts. Please wait a few minutes and try again." }, { status: 429 })
  }

  const { code } = await req.json().catch(() => ({ code: "" }))
  const result = await requestCaLink(session.user_id as string, String(code ?? ""))

  if (result.ok) {
    return NextResponse.json({
      ok: true,
      status: result.status,
      caFirm: result.caFirm,
      message: result.status === "active"
        ? `Already linked to ${result.caFirm}.`
        : `Request sent to ${result.caFirm}. They'll approve it from their console.`,
    })
  }
  const msg: Record<string, string> = {
    invalid_code: "That referral code doesn't match a CA. Double-check it with your accountant.",
    self: "You can't link your own account.",
    unprovisioned: "CA linking isn't available yet. Please try again shortly.",
    failed: "Couldn't send the request right now. Please try again.",
  }
  return NextResponse.json({ error: msg[result.error] ?? "Couldn't link." }, { status: result.error === "invalid_code" ? 404 : 400 })
}
