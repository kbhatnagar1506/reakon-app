export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { startConnection } from "@/lib/gst/auth"
import { GstError } from "@/lib/gst/errors"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { gstin, gstUsername } = await req.json()
    if (!gstin || !gstUsername) {
      return NextResponse.json({ error: "GSTIN and GST portal username are required." }, { status: 400 })
    }

    const { legalName } = await startConnection({ userId: session.user_id, gstin, gstUsername })
    return NextResponse.json({ status: "otp_sent", legalName })
  } catch (err) {
    if (err instanceof GstError) {
      const status = err.kind === "bad_request" ? 400 : 502
      return NextResponse.json({ error: err.message, kind: err.kind, code: err.code }, { status })
    }
    console.error("[gst/connect/start]", err)
    return NextResponse.json({ error: "Could not start the GST connection. Please try again." }, { status: 500 })
  }
}
