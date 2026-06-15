export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { signedUrl } from "@/lib/storage"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { id } = await params
    const url = await signedUrl({ documentId: id, requestingUserId: session.user_id, ttlSeconds: 300 })

    return NextResponse.json({ url })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to get document URL."
    const status = msg === "Access denied." ? 403 : 500
    return NextResponse.json({ error: msg }, { status })
  }
}
