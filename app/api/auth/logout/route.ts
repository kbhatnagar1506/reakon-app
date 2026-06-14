export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { revokeSession } from "@/lib/session"

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    const res = NextResponse.json({ status: "ok" })
    if (token) await revokeSession(token, res)
    return res
  } catch (err: unknown) {
    console.error("[auth/logout]", err)
    return NextResponse.json({ error: "Logout failed." }, { status: 500 })
  }
}
