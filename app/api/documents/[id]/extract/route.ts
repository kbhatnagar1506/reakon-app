export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"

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
    const supabase = createServerClient()

    // IDOR guard: verify ownership
    const { data: doc, error: docErr } = await supabase
      .from("documents")
      .select("user_id, mime_type, original_filename")
      .eq("id", id)
      .single()

    if (docErr || !doc) return NextResponse.json({ error: "Document not found." }, { status: 404 })
    if (doc.user_id !== session.user_id) return NextResponse.json({ error: "Access denied." }, { status: 403 })

    // Return extraction result if it exists
    const { data: extraction } = await supabase
      .from("document_extractions")
      .select("*")
      .eq("document_id", id)
      .single()

    return NextResponse.json({ extraction: extraction ?? null })
  } catch (err) {
    console.error("[documents/extract]", err)
    return NextResponse.json({ error: "Failed to get extraction." }, { status: 500 })
  }
}
