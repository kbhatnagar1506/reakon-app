export const runtime = "nodejs"

// Owner-side attribution: the business owner adds their CA's referral code to link
// their account to that CA (also the 20%-incentive attribution). Session-authed.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { linkClientToCa } from "@/lib/ca/portal"

export async function POST(req: NextRequest) {
  const token = req.cookies.get("reakon_session")?.value
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const session = await getSession(token)
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { code } = await req.json().catch(() => ({ code: "" }))
  const result = await linkClientToCa(session.user_id as string, String(code ?? ""))

  if (result.ok) return NextResponse.json({ ok: true, caFirm: result.caFirm })
  const msg: Record<string, string> = {
    invalid_code: "That referral code doesn't match a CA. Double-check it with your accountant.",
    self: "You can't link your own account.",
    unprovisioned: "CA linking isn't available yet. Please try again shortly.",
    failed: "Couldn't link right now. Please try again.",
  }
  return NextResponse.json({ error: msg[result.error] ?? "Couldn't link." }, { status: result.error === "invalid_code" ? 404 : 400 })
}
