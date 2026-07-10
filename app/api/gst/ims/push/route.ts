export const runtime = "nodejs"

// Manually push the signed-in user's queued IMS choices to the portal NOW, instead
// of waiting for the once-daily gst-ims cron. For users racing the 2B-draft cutoff.
// LIVE WRITE: commits Accept/Reject/Pending to the real GSTN IMS via /ims/save.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { pushPendingImsActions } from "@/lib/gst/ims"
import { GstError } from "@/lib/gst/errors"
import { rateLimit } from "@/lib/ratelimit"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`gst-ims-push:${session.user_id}`, 15, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const result = await pushPendingImsActions(session.user_id)
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    if (err instanceof GstError) {
      const status = err.isAuth ? 409 : 502
      return NextResponse.json({ error: err.message, kind: err.kind }, { status })
    }
    console.error("[gst/ims/push]", err)
    return NextResponse.json({ error: "Could not push to the portal. Please try again." }, { status: 500 })
  }
}
