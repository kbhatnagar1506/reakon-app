export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"

// Lightweight keep-alive. The client posts here on genuine user activity so the
// server-side idle window slides forward even when the user is reading or typing
// without navigating (e.g. scanning a report, drafting a question in the AI dock).
// getSession() both enforces the idle timeout and bumps last_used_at. A 401 tells the
// client the session already lapsed → it logs out and redirects.
export async function POST(req: NextRequest) {
  const token = req.cookies.get("reakon_session")?.value
  if (!token) return NextResponse.json({ ok: false }, { status: 401 })
  const session = await getSession(token)
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  return NextResponse.json({ ok: true })
}
