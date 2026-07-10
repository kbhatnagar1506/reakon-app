export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { rateLimit } from "@/lib/ratelimit"

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`documents-list:${session.user_id}`, 60, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const supabase = createServerClient()
    const { data, error } = await supabase
      .from("documents")
      .select("id, original_filename, mime_type, size_bytes, source, created_at")
      .eq("user_id", session.user_id)
      .is("deleted_at", null)
      .is("storage_deleted_at", null)
      .order("created_at", { ascending: false })

    if (error) {
      console.error("[documents] list error:", error)
      return NextResponse.json({ error: "Failed to load documents." }, { status: 500 })
    }

    return NextResponse.json({ documents: data ?? [] })
  } catch (err) {
    console.error("[documents]", err)
    return NextResponse.json({ error: "Failed to load documents." }, { status: 500 })
  }
}
