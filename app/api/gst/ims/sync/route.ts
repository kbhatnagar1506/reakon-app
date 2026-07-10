export const runtime = "nodejs"

// Pull the signed-in user's IMS inbox (all 8 sections) and upsert it locally.
// Called from the IMS console "Refresh" button and after each committed action
// to reconcile true portal state.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { syncImsForUser } from "@/lib/gst/ims"
import { GstError } from "@/lib/gst/errors"
import { rateLimit } from "@/lib/ratelimit"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`gst-ims-sync:${session.user_id}`, 8, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const result = await syncImsForUser(session.user_id)
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof GstError) {
      const status = err.isAuth ? 409 : 502
      return NextResponse.json({ error: err.message, kind: err.kind }, { status })
    }
    console.error("[gst/ims/sync]", err)
    return NextResponse.json({ error: "Could not sync IMS. Please try again." }, { status: 500 })
  }
}
