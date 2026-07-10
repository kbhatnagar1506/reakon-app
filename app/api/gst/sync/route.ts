export const runtime = "nodejs"

// Trigger a 12-month GSTR-2B sync for the signed-in user. Idempotent: identical
// chksum re-pulls are no-ops. Called from the dashboard "Refresh" button and
// (later) by a post-connect hook / cron.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { sync2bForUser } from "@/lib/gst/sync2b"
import { GstError } from "@/lib/gst/errors"
import { rateLimit } from "@/lib/ratelimit"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`gst-sync:${session.user_id}`, 5, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const result = await sync2bForUser(session.user_id, { months: 12 })
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof GstError) {
      const status = err.isAuth ? 409 : 502
      return NextResponse.json({ error: err.message, kind: err.kind }, { status })
    }
    console.error("[gst/sync]", err)
    return NextResponse.json({ error: "Could not sync GST data. Please try again." }, { status: 500 })
  }
}
