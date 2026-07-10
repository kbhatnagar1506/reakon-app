export const runtime = "nodejs"

// One-directional Tally export (Reakon → Tally), PURCHASE vouchers only.
// GET returns a Tally-importable XML file of the signed-in user's inward purchase
// bills. Session auth mirrors app/api/gst/reconcile/route.ts exactly; the bill
// selection mirrors reconcileForUser() in lib/gst/reconcile.ts (inward purchases:
// user_id, own deleted_at null, status='done', parent documents.deleted_at null,
// not superseded, direction = inward).

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { normGstin } from "@/lib/gemini"
import { buildTallyPurchaseXml, type TallyPurchaseVoucher } from "@/lib/tally/export"
import { rateLimit } from "@/lib/ratelimit"

export async function GET(req: NextRequest) {
  try {
    // ── auth (copied from app/api/gst/reconcile/route.ts) ──────────────
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const userId = session.user_id as string

    if (!rateLimit(`tally-export:${userId}`, 20, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const supabase = createServerClient()

    // Own GSTIN — used (same as reconcile) to decide which extractions are inward
    // purchases (a vendor that isn't us, or a buyer_gstin that IS us).
    const { data: cred } = await supabase
      .from("gst_credentials")
      .select("gstin")
      .eq("user_id", userId)
      .maybeSingle()
    const ownGstin = cred?.gstin ? (normGstin(cred.gstin) ?? cred.gstin) : null

    // ── bill selection (mirrors reconcileForUser in lib/gst/reconcile.ts) ──
    // Join to the PARENT document and require it un-deleted: the parent
    // documents.deleted_at is the single source of truth for soft-delete.
    const { data: billRows } = await supabase
      .from("document_extractions")
      .select(
        "vendor_gstin, vendor_name, buyer_gstin, invoice_number, invoice_date, taxable_amount, cgst_amount, sgst_amount, igst_amount, cess_amount, itc_scenario, documents!inner(deleted_at)",
      )
      .eq("user_id", userId)
      .is("deleted_at", null)
      .eq("status", "done")
      .is("documents.deleted_at", null)

    const vouchers: TallyPurchaseVoucher[] = (billRows ?? [])
      .filter((b) => {
        // Drop superseded (old copy of a corrected re-send) — same as reconcile.
        if (b.itc_scenario === "superseded") return false
        const v = normGstin(b.vendor_gstin as string | null)
        if (b.buyer_gstin && ownGstin && normGstin(b.buyer_gstin as string) === ownGstin) return true
        // A purchase = has a vendor that isn't us. When we don't know our own GSTIN,
        // fall back to "has any vendor" so an unconnected user still gets an export.
        return ownGstin ? !!v && v !== ownGstin : !!v
      })
      .map((b) => ({
        invoiceNo: (b.invoice_number as string | null) ?? "",
        dateISO: (b.invoice_date as string | null) ?? "",
        // Party ledger name: vendor_name, fallback vendor_gstin, else Unknown Supplier
        // (buildTallyPurchaseXml applies the "Unknown Supplier" final fallback).
        vendorName:
          ((b.vendor_name as string | null) ?? "").trim() ||
          ((b.vendor_gstin as string | null) ?? "").trim(),
        vendorGstin: (b.vendor_gstin as string | null) ?? null,
        taxable: Number(b.taxable_amount ?? 0),
        igst: Number(b.igst_amount ?? 0),
        cgst: Number(b.cgst_amount ?? 0),
        sgst: Number(b.sgst_amount ?? 0),
        cess: Number(b.cess_amount ?? 0),
      }))

    const xml = buildTallyPurchaseXml(vouchers, {})

    const now = new Date()
    const stamp =
      `${now.getFullYear()}` +
      `${String(now.getMonth() + 1).padStart(2, "0")}` +
      `${String(now.getDate()).padStart(2, "0")}`

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="reakon-tally-purchases-${stamp}.xml"`,
      },
    })
  } catch (err) {
    console.error("[tally/export]", err)
    return NextResponse.json({ error: "Could not build the Tally export. Please try again." }, { status: 500 })
  }
}
