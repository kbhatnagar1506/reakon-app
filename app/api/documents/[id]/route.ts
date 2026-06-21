export const runtime = "nodejs"

// Soft-delete a document (hides it from the dashboard; storage cleanup is a
// separate sweep). The ITC verdict row is left intact for audit — deleting the
// bill should not silently rewrite history.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { id } = await params
    const supabase = createServerClient()

    const { data: doc } = await supabase.from("documents").select("user_id").eq("id", id).single()
    if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 })
    if (doc.user_id !== session.user_id) return NextResponse.json({ error: "Access denied." }, { status: 403 })

    const { error } = await supabase
      .from("documents")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
    if (error) throw new Error(error.message)

    return NextResponse.json({ status: "deleted" })
  } catch (err) {
    console.error("[documents DELETE]", err)
    return NextResponse.json({ error: "Failed to delete document." }, { status: 500 })
  }
}
