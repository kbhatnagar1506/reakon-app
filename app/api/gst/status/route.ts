export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const view = await getConnectionView(session.user_id)
    return NextResponse.json({ connection: view })
  } catch (err) {
    console.error("[gst/status]", err)
    return NextResponse.json({ error: "Failed to load connection status." }, { status: 500 })
  }
}
