export const runtime = "nodejs"

import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { markBillPaid } from "@/lib/gst/reversal"
import { rateLimit } from "@/lib/ratelimit"

// Mark a purchase bill as paid to the supplier (stops its 180-day reversal clock),
// or clear it by passing paid:false.
export async function POST(req: Request) {
  const token = (await cookies()).get("reakon_session")?.value
  const session = token ? await getSession(token) : null
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  if (!rateLimit(`bills-mark-paid:${session.user_id}`, 40, 5 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
  }

  const body = await req.json().catch(() => null)
  if (!body?.documentId) {
    return NextResponse.json({ error: "documentId is required" }, { status: 400 })
  }

  const paidAt = body.paid === false ? null : new Date().toISOString()
  const res = await markBillPaid(session.user_id, String(body.documentId), paidAt)
  if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 500 })
  return NextResponse.json({ ok: true, paidAt })
}
