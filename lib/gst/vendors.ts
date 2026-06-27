// Vendor view — one row per supplier, rolled up from reconciliation_results
// (the reconciled truth: each invoice tagged matched / missing_in_2b / unbooked).
// Gives the user a "who owes me credit, and who's putting it at risk" picture,
// sorted by most-recent activity. This is also the surface the recovery loop
// (nudging non-filing vendors) will hang off.

import { createServerClient } from "@/lib/supabase/server"
import { normGstin } from "@/lib/gemini"
import { windowPeriods } from "@/lib/gst/window"

function r2(n: number): number {
  return Math.round(n * 100) / 100
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** Sortable numeric key from an invoice/portal date (YYYY-MM-DD or DD-MM-YYYY). */
function dateKey(d?: string | null): number {
  if (!d) return 0
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d)
  if (m) return Number(m[1] + m[2] + m[3])
  m = /^(\d{2})-(\d{2})-(\d{4})/.exec(d)
  if (m) return Number(m[3] + m[2] + m[1])
  return 0
}

/** "032026" → "Mar 2026". */
function periodLabel(p?: string | null): string | null {
  if (!p || !/^\d{6}$/.test(p)) return null
  return `${MONTHS[Number(p.slice(0, 2)) - 1] ?? "?"} ${p.slice(2)}`
}

export type VendorStatus = "at_risk" | "unbooked_only" | "ok"

export interface VendorRow {
  gstin: string | null
  name: string
  invoiceCount: number
  totalTax: number
  atRiskCount: number
  atRiskTax: number        // missing_in_2b — vendor hasn't filed, your credit is at risk
  unbookedCount: number    // in their 2B, but we have no bill from you
  matchedCount: number     // filed & reconciled — all good
  lastActivity: string | null   // human label of the most recent invoice/period
  lastActivityKey: number       // sortable (YYYYMMDD-ish) for date ordering
  status: VendorStatus
}

export interface VendorsView {
  vendors: VendorRow[]     // sorted: at-risk first, then most-recent
  totals: { vendors: number; atRiskVendors: number; atRiskTax: number; atRiskInvoices: number }
}

interface Acc {
  gstin: string | null
  name: string
  invoiceCount: number
  totalTax: number
  atRiskCount: number
  atRiskTax: number
  unbookedCount: number
  matchedCount: number
  lastKey: number
  lastLabel: string | null
}

const ATTENTION_OK = new Set(["matched_exact", "matched_fuzzy", "matched_ai", "value_mismatch"])

export async function getVendors(userId: string): Promise<VendorsView> {
  const supabase = createServerClient()
  const win = new Set(windowPeriods())

  const { data } = await supabase
    .from("reconciliation_results")
    .select(
      "state, matched_period, matched_supplier_gstin, matched_supplier_name, matched_date, tax_amount, bill_id, " +
        "bill:document_extractions(vendor_name, vendor_gstin, invoice_date, documents!inner(deleted_at))",
    )
    .eq("user_id", userId)

  const byVendor = new Map<string, Acc>()

  for (const r of (data ?? []) as Record<string, any>[]) {
    const state = r.state as string
    if (state === "duplicate") continue
    // Drop rows whose bill's parent document was soft-deleted (PostgREST nulls the
    // embed under documents!inner; a non-null bill_id with a null bill means deleted).
    if (r.bill_id && !r.bill) continue
    // Keep only in-window (or bill-only) rows, mirroring the rest of the dashboard.
    if (r.matched_period && !win.has(r.matched_period as string)) continue

    const bill = r.bill as { vendor_name?: string; vendor_gstin?: string; invoice_date?: string } | null
    const rawGstin = (bill?.vendor_gstin as string) ?? (r.matched_supplier_gstin as string) ?? null
    const name = (bill?.vendor_name as string) ?? (r.matched_supplier_name as string) ?? "Unknown vendor"
    const key = (rawGstin && (normGstin(rawGstin) ?? rawGstin)) || name.toUpperCase()

    const tax = Number(r.tax_amount) || 0
    const date = (bill?.invoice_date as string) ?? (r.matched_date as string) ?? null
    const k = dateKey(date) || (r.matched_period ? Number((r.matched_period as string).slice(2) + (r.matched_period as string).slice(0, 2)) * 100 : 0)
    const label = date ?? periodLabel(r.matched_period as string)

    let v = byVendor.get(key)
    if (!v) {
      v = { gstin: rawGstin, name, invoiceCount: 0, totalTax: 0, atRiskCount: 0, atRiskTax: 0, unbookedCount: 0, matchedCount: 0, lastKey: 0, lastLabel: null }
      byVendor.set(key, v)
    }
    v.invoiceCount += 1
    v.totalTax += tax
    if (state === "missing_in_2b") { v.atRiskCount += 1; v.atRiskTax += tax }
    else if (state === "unbooked") v.unbookedCount += 1
    else if (ATTENTION_OK.has(state)) v.matchedCount += 1
    if (k > v.lastKey) { v.lastKey = k; v.lastLabel = label }
    if (rawGstin && !v.gstin) v.gstin = rawGstin
  }

  const vendors: VendorRow[] = [...byVendor.values()].map((v) => ({
    gstin: v.gstin,
    name: v.name,
    invoiceCount: v.invoiceCount,
    totalTax: r2(v.totalTax),
    atRiskCount: v.atRiskCount,
    atRiskTax: r2(v.atRiskTax),
    unbookedCount: v.unbookedCount,
    matchedCount: v.matchedCount,
    lastActivity: v.lastLabel,
    lastActivityKey: v.lastKey,
    status: v.atRiskTax > 0 ? "at_risk" : v.unbookedCount > 0 && v.matchedCount === 0 ? "unbooked_only" : "ok",
  }))

  // At-risk vendors first (biggest exposure on top), then most-recent activity.
  vendors.sort((a, b) => {
    if ((b.atRiskTax > 0 ? 1 : 0) !== (a.atRiskTax > 0 ? 1 : 0)) return (b.atRiskTax > 0 ? 1 : 0) - (a.atRiskTax > 0 ? 1 : 0)
    if (b.atRiskTax !== a.atRiskTax) return b.atRiskTax - a.atRiskTax
    return 0
  })

  const totals = vendors.reduce(
    (acc, v) => {
      acc.vendors += 1
      if (v.atRiskTax > 0) { acc.atRiskVendors += 1; acc.atRiskTax += v.atRiskTax; acc.atRiskInvoices += v.atRiskCount }
      return acc
    },
    { vendors: 0, atRiskVendors: 0, atRiskTax: 0, atRiskInvoices: 0 },
  )
  totals.atRiskTax = r2(totals.atRiskTax)

  return { vendors, totals }
}
