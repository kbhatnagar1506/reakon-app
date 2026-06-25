export const runtime = "nodejs"

// Recompute the signed-in user's bill↔2B/2A reconciliation on demand
// (the "Re-run reconciliation" button). The daily gst-reconcile cron keeps it fresh.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { reconcileForUser } from "@/lib/gst/reconcile"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const result = await reconcileForUser(session.user_id)
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    console.error("[gst/reconcile]", err)
    return NextResponse.json({ error: "Could not reconcile. Please try again." }, { status: 500 })
  }
}
