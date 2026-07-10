export const runtime = "nodejs"

// CA-side link approval. GET → this CA's pending link requests. POST {linkId, action}
// → approve / reject. Session-authed AND role-gated to role='ca'; the underlying RPCs
// filter on ca_user_id, so a CA can only ever act on their OWN requests (no IDOR).

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { getCaPendingRequests, approveCaLink, rejectCaLink } from "@/lib/ca/portal"
import { rateLimit } from "@/lib/ratelimit"

async function requireCa(req: NextRequest): Promise<string | null> {
  const token = req.cookies.get("reakon_session")?.value
  if (!token) return null
  const session = await getSession(token)
  if (!session) return null
  const supabase = createServerClient()
  const { data: user } = await supabase.from("users").select("role").eq("id", session.user_id).maybeSingle()
  return user?.role === "ca" ? (session.user_id as string) : null
}

export async function GET(req: NextRequest) {
  const caUserId = await requireCa(req)
  if (!caUserId) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!rateLimit(`ca-requests:${caUserId}`, 30, 5 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
  }
  return NextResponse.json({ requests: await getCaPendingRequests(caUserId) })
}

export async function POST(req: NextRequest) {
  const caUserId = await requireCa(req)
  if (!caUserId) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!rateLimit(`ca-requests:${caUserId}`, 30, 5 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
  }

  const { linkId, action } = await req.json().catch(() => ({ linkId: "", action: "" }))
  if (!linkId || (action !== "approve" && action !== "reject")) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 })
  }
  const result = action === "approve"
    ? await approveCaLink(caUserId, String(linkId))
    : await rejectCaLink(caUserId, String(linkId))
  if (!result.ok) return NextResponse.json({ error: "Couldn't update that request." }, { status: 400 })
  return NextResponse.json({ ok: true })
}
