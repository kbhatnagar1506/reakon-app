export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { rateLimit } from "@/lib/ratelimit"

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`gst-status:${session.user_id}`, 60, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const view = await getConnectionView(session.user_id)
    return NextResponse.json({ connection: view })
  } catch (err) {
    console.error("[gst/status]", err)
    return NextResponse.json({ error: "Failed to load connection status." }, { status: 500 })
  }
}
