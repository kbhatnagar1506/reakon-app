export const runtime = "nodejs"

// Soft-delete a document (hides it from the dashboard; storage cleanup is a
// separate sweep). The ITC verdict row is left intact for audit — deleting the
// bill should not silently rewrite history.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { rateLimit } from "@/lib/ratelimit"

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`documents-delete:${session.user_id}`, 20, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const { id } = await params
    const supabase = createServerClient()

    const { data: doc } = await supabase.from("documents").select("user_id").eq("id", id).single()
    if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 })
    if (doc.user_id !== session.user_id) return NextResponse.json({ error: "Access denied." }, { status: 403 })

    const now = new Date().toISOString()

    // The PARENT documents row is the single source of truth for soft-delete —
    // all read paths gate on documents.deleted_at — so this update MUST succeed.
    const { error } = await supabase
      .from("documents")
      .update({ deleted_at: now })
      .eq("id", id)
    if (error) throw new Error(error.message)

    // Mirror the soft-delete onto the extraction so the two stay in sync. Read
    // paths already treat the parent as authoritative, but a divergence here
    // (parent deleted, extraction not) is exactly the bug that made deleted bills
    // reappear — so its error is checked too, not swallowed.
    const { error: extError } = await supabase
      .from("document_extractions")
      .update({ deleted_at: now })
      .eq("document_id", id)
    if (extError) throw new Error(extError.message)

    return NextResponse.json({ status: "deleted" })
  } catch (err) {
    console.error("[documents DELETE]", err)
    return NextResponse.json({ error: "Failed to delete document." }, { status: 500 })
  }
}
