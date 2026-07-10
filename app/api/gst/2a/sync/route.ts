export const runtime = "nodejs"

// Manually refresh the signed-in user's live GSTR-2A (the "Refresh" button on the
// 2A Live section). The daily gst-2a cron keeps it fresh; this is for on-demand pulls.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { sync2aForUser } from "@/lib/gst/sync2a"
import { GstError } from "@/lib/gst/errors"
import { rateLimit } from "@/lib/ratelimit"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`gst-2a-sync:${session.user_id}`, 5, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const result = await sync2aForUser(session.user_id)
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof GstError) {
      const status = err.isAuth ? 409 : 502
      return NextResponse.json({ error: err.message, kind: err.kind }, { status })
    }
    console.error("[gst/2a/sync]", err)
    return NextResponse.json({ error: "Could not refresh 2A. Please try again." }, { status: 500 })
  }
}
