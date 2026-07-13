export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { rateLimit } from "@/lib/ratelimit"
import { checkArithmetic } from "@/lib/extract-validate"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`documents-extract-status:${session.user_id}`, 60, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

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

    // Return every bill extracted from the file, ordered. `extraction` (the first
    // bill) is kept for backward-compatible callers that expect a single object.
    const { data: extractions } = await supabase
      .from("document_extractions")
      .select("*")
      .eq("document_id", id)
      .order("bill_index", { ascending: true })

    const list = extractions ?? []
    return NextResponse.json({ extractions: list, extraction: list[0] ?? null })
  } catch (err) {
    console.error("[documents/extract]", err)
    return NextResponse.json({ error: "Failed to get extraction." }, { status: 500 })
  }
}

const EDITABLE = new Set([
  "document_type", "vendor_name", "vendor_gstin", "buyer_name", "invoice_number",
  "invoice_date", "place_of_supply", "taxable_amount", "cgst_amount", "sgst_amount",
  "igst_amount", "cess_amount", "total_amount",
  // Verdict overrides — user may correct the ITC classification.
  "itc_scenario", "blocked_category",
])
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const VALID_ITC_SCENARIOS = new Set([
  "claimable_pending_connector", "blocked", "reverse_charge",
  "invalid_gstin", "cancelled_gstin", "duplicate",
  "sales_receipt", "composition", "superseded",
])

const VALID_BLOCKED_CATS = new Set([
  "motor_vehicles", "vessels_aircraft", "vehicle_insurance_repair",
  "food_beverage", "beauty_wellness", "health_services",
  "club_fitness_membership", "employee_insurance_ltc",
  "works_contract_immovable", "construction_own_account",
  "personal_consumption", "lost_stolen_gifts_samples",
  "composition_tax_paid", "csr",
])

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`documents-extract:${session.user_id}`, 15, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const { id } = await params
    const supabase = createServerClient()

    // IDOR guard.
    const { data: doc } = await supabase.from("documents").select("user_id").eq("id", id).single()
    if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 })
    if (doc.user_id !== session.user_id) return NextResponse.json({ error: "Access denied." }, { status: 403 })

    const body = (await req.json()) as Record<string, unknown>
    // Which bill in the file to edit — a file may hold several. Defaults to the first.
    const billIndex = Number.isInteger(body.bill_index) ? (body.bill_index as number) : 0

    // Current row state — needed to (a) validate the FINAL scenario/category when a
    // PATCH touches only one of the two verdict fields, and (b) merge amounts for
    // the cross-field arithmetic check below.
    const { data: current } = await supabase
      .from("document_extractions")
      .select("itc_scenario, blocked_category, taxable_amount, cgst_amount, sgst_amount, igst_amount, cess_amount, total_amount")
      .eq("document_id", id)
      .eq("bill_index", billIndex)
      .maybeSingle()

    const patch: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(body)) {
      if (!EDITABLE.has(k)) continue
      if (k === "invoice_date") {
        patch[k] = typeof v === "string" && ISO_DATE.test(v) ? v : null
      } else if (k.endsWith("_amount")) {
        const n = v === "" || v == null ? null : Number(v)
        patch[k] = Number.isFinite(n as number) ? n : null
      } else if (k === "itc_scenario") {
        if (v === "" || v == null) { patch[k] = null; continue }
        if (!VALID_ITC_SCENARIOS.has(v as string)) {
          return NextResponse.json({ error: `Invalid itc_scenario: ${String(v)}` }, { status: 400 })
        }
        patch[k] = v
      } else if (k === "blocked_category") {
        if (v === "" || v == null) { patch[k] = null; continue }
        if (!VALID_BLOCKED_CATS.has(v as string)) {
          return NextResponse.json({ error: `Invalid blocked_category: ${String(v)}` }, { status: 400 })
        }
        patch[k] = v
      } else {
        patch[k] = v === "" ? null : v
      }
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "No editable fields supplied." }, { status: 400 })
    }

    // Keep the ITC verdict internally consistent. The final scenario is the patched
    // value when supplied, else the current persisted one; blocked_category and the
    // derived itc_blocked flag must agree with it.
    if ("itc_scenario" in patch || "blocked_category" in patch) {
      const finalScenario = ("itc_scenario" in patch ? patch.itc_scenario : current?.itc_scenario) as string | null
      if (finalScenario === "blocked") {
        const finalCat = ("blocked_category" in patch ? patch.blocked_category : current?.blocked_category) as string | null
        if (!finalCat) {
          return NextResponse.json({ error: "A blocked verdict requires a §17(5) category." }, { status: 400 })
        }
      } else {
        // A non-blocked verdict can't carry a blocked category — clear it.
        patch.blocked_category = null
      }
      // itc_blocked is derived server-side, never trusted from the client.
      patch.itc_blocked = finalScenario === "blocked"
    }

    // A manual correction clears the needs-review flag — UNLESS the corrected
    // figures still don't add up (taxable + taxes ≠ total beyond tolerance). We
    // save anyway (the user may be faithfully copying a genuinely wrong invoice)
    // but keep the row flagged so it isn't silently trusted downstream.
    const amt = (k: string): number | null => {
      if (k in patch) return patch[k] as number | null
      const v = (current as Record<string, unknown> | null)?.[k]
      return v == null ? null : Number(v)
    }
    const arithmetic = checkArithmetic({
      taxable_amount: amt("taxable_amount"),
      cgst_amount: amt("cgst_amount"),
      sgst_amount: amt("sgst_amount"),
      igst_amount: amt("igst_amount"),
      cess_amount: amt("cess_amount"),
      total_amount: amt("total_amount"),
    })
    patch.needs_review = !arithmetic.ok

    const { error } = await supabase.from("document_extractions").update(patch).eq("document_id", id).eq("bill_index", billIndex)
    if (error) throw new Error(error.message)

    const { data: extraction } = await supabase
      .from("document_extractions").select("*").eq("document_id", id).eq("bill_index", billIndex).single()
    return NextResponse.json({ extraction })
  } catch (err) {
    console.error("[documents/extract PATCH]", err)
    return NextResponse.json({ error: "Failed to save changes." }, { status: 500 })
  }
}
