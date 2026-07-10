export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { completeConnection } from "@/lib/gst/auth"
import { clientIpFrom } from "@/lib/gst/request-ip"
import { GstError } from "@/lib/gst/errors"
import { rateLimit } from "@/lib/ratelimit"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`gst-connect-verify:${session.user_id}`, 8, 10 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const { otp } = await req.json()
    if (!otp) return NextResponse.json({ error: "OTP is required." }, { status: 400 })

    const connection = await completeConnection({ userId: session.user_id, otp, clientIp: clientIpFrom(req) })
    return NextResponse.json({ status: "connected", connection })
  } catch (err) {
    if (err instanceof GstError) {
      const status = err.kind === "bad_request" ? 400 : (err.isAuth ? 401 : 502)
      return NextResponse.json({ error: err.message, kind: err.kind, code: err.code }, { status })
    }
    console.error("[gst/connect/verify]", err)
    return NextResponse.json({ error: "Could not verify the OTP. Please try again." }, { status: 500 })
  }
}
