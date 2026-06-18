export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { disconnect } from "@/lib/gst/auth"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    await disconnect(session.user_id)
    return NextResponse.json({ status: "disconnected" })
  } catch (err) {
    console.error("[gst/disconnect]", err)
    return NextResponse.json({ error: "Could not disconnect. Please try again." }, { status: 500 })
  }
}
