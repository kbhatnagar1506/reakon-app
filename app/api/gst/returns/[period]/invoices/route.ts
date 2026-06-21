export const runtime = "nodejs"

// Lazy month drill-down for the My GST page: every invoice for one period —
// GSTR-1 sales + GSTR-2B purchases + the user's uploaded bills. Session-auth;
// getMonthInvoices scopes every query to the session user.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { getMonthInvoices } from "@/lib/gst/returns"

const PERIOD = /^\d{6}$/ // MMYYYY

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ period: string }> },
) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { period } = await params
    if (!PERIOD.test(period)) {
      return NextResponse.json({ error: "Invalid period (expected MMYYYY)." }, { status: 400 })
    }

    const data = await getMonthInvoices(session.user_id, period)
    return NextResponse.json(data)
  } catch (err) {
    console.error("[gst/returns/invoices]", err)
    return NextResponse.json({ error: "Could not load invoices." }, { status: 500 })
  }
}
