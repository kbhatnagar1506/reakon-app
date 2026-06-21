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

// Editable fields a user may correct on an extraction. Tax/identity fields only —
// status/itc_scenario/raw_ocr stay system-owned.
const EDITABLE = new Set([
  "document_type", "vendor_name", "vendor_gstin", "buyer_name", "invoice_number",
  "invoice_date", "place_of_supply", "taxable_amount", "cgst_amount", "sgst_amount",
  "igst_amount", "cess_amount", "total_amount",
])
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export async function PATCH(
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

    // IDOR guard.
    const { data: doc } = await supabase.from("documents").select("user_id").eq("id", id).single()
    if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 })
    if (doc.user_id !== session.user_id) return NextResponse.json({ error: "Access denied." }, { status: 403 })

    const body = (await req.json()) as Record<string, unknown>
    const patch: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(body)) {
      if (!EDITABLE.has(k)) continue
      if (k === "invoice_date") {
        patch[k] = typeof v === "string" && ISO_DATE.test(v) ? v : null
      } else if (k.endsWith("_amount")) {
        const n = v === "" || v == null ? null : Number(v)
        patch[k] = Number.isFinite(n as number) ? n : null
      } else {
        patch[k] = v === "" ? null : v
      }
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "No editable fields supplied." }, { status: 400 })
    }
    // A manual correction clears the needs-review flag.
    patch.needs_review = false

    const { error } = await supabase.from("document_extractions").update(patch).eq("document_id", id)
    if (error) throw new Error(error.message)

    const { data: extraction } = await supabase
      .from("document_extractions").select("*").eq("document_id", id).single()
    return NextResponse.json({ extraction })
  } catch (err) {
    console.error("[documents/extract PATCH]", err)
    return NextResponse.json({ error: "Failed to save changes." }, { status: 500 })
  }
}
