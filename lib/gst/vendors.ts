// Vendor view — one row per supplier, rolled up from reconciliation_results
// (the reconciled truth: each invoice tagged matched / missing_in_2b / unbooked).
// Gives the user a "who owes me credit, and who's putting it at risk" picture,
// sorted by most-recent activity. This is also the surface the recovery loop
// (nudging non-filing vendors) will hang off.

import { createServerClient } from "@/lib/supabase/server"
import { normGstin } from "@/lib/gemini"
import { windowPeriods } from "@/lib/gst/window"
import { periodLabel } from "@/lib/gst/overview"
import { is164Expired } from "@/lib/gst/reconcile"

function r2(n: number): number {
  return Math.round(n * 100) / 100
}

/** Sortable numeric key from an invoice/portal date (YYYY-MM-DD or DD-MM-YYYY). */
function dateKey(d?: string | null): number {
  if (!d) return 0
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d)
  if (m) return Number(m[1] + m[2] + m[3])
  m = /^(\d{2})-(\d{2})-(\d{4})/.exec(d)
  if (m) return Number(m[3] + m[2] + m[1])
  return 0
}

/** Canonical "032026" → "Mar 2026" (lib/gst/overview), null-tolerant for this file. */
function periodLabelOrNull(p?: string | null): string | null {
  return p && /^\d{6}$/.test(p) ? periodLabel(p) : null
}

export type VendorStatus = "at_risk" | "blocked" | "unbooked_only" | "ok"

export interface VendorContact {
  phone: string | null
  email: string | null
  optedOut: boolean
  lastNudgedAt: string | null
  nudgeCount: number
  lastReply: string | null
  lastReplyAt: string | null
  replyIntent: string | null
}

export interface VendorRow {
  key: string              // stable vendor key (normalized GSTIN, else name) — for the nudge API
  gstin: string | null
  name: string
  invoiceCount: number
  totalTax: number
  atRiskCount: number
  atRiskTax: number        // missing_in_2b AND claimable — vendor hasn't filed; chasing helps
  blockedTax: number       // missing_in_2b BUT 17(5)-blocked — can't claim it; don't chase
  blockedCount: number
  rcmTax: number           // missing_in_2b BUT reverse-charge — ITC depends on YOUR self-payment,
  rcmCount: number         // not the vendor's filing; chasing them is wrong advice, don't nudge
  unbookedCount: number    // in their 2B, but we have no bill from you
  matchedCount: number     // filed & reconciled — all good
  lastActivity: string | null   // human label of the most recent invoice/period
  lastActivityKey: number       // sortable (YYYYMMDD-ish) for date ordering
  reprInvoiceNo: string | null  // a representative at-risk invoice, for the reminder message
  reprInvoiceDate: string | null
  contact: VendorContact | null // null until captured/added
  status: VendorStatus
}

/** Stable per-vendor key: normalized GSTIN when present, else upper-cased name.
 *  MUST match the vendor_contacts upsert key (the unique index is GSTIN-only,
 *  so GSTIN-less vendors are deduped on name in app code). */
export function vendorKey(gstin: string | null, name: string): string {
  return (gstin && (normGstin(gstin) ?? gstin)) || name.toUpperCase()
}

export interface VendorsView {
  vendors: VendorRow[]     // sorted: at-risk first, then most-recent
  totals: { vendors: number; atRiskVendors: number; atRiskTax: number; atRiskInvoices: number; blockedTax: number; rcmTax: number }
}

interface Acc {
  key: string
  gstin: string | null
  name: string
  invoiceCount: number
  totalTax: number
  atRiskCount: number
  atRiskTax: number
  blockedTax: number
  blockedCount: number
  rcmTax: number
  rcmCount: number
  unbookedCount: number
  matchedCount: number
  lastKey: number
  lastLabel: string | null
  reprInvoiceNo: string | null
  reprInvoiceDate: string | null
  reprTax: number   // pick the largest CLAIMABLE at-risk invoice as representative
}

const ATTENTION_OK = new Set(["matched_exact", "matched_fuzzy", "matched_ai", "value_mismatch"])

export async function getVendors(userId: string): Promise<VendorsView> {
  const supabase = createServerClient()
  const win = new Set(windowPeriods())
  const now = new Date()

  // The reconciliation rows and the contacts map are independent — fetch both in one
  // parallel batch instead of querying contacts only after the row loop finishes.
  const [{ data }, contacts] = await Promise.all([
    supabase
      .from("reconciliation_results")
      .select(
        "state, matched_period, matched_supplier_gstin, matched_supplier_name, matched_inum, matched_date, tax_amount, bill_id, " +
          "bill:document_extractions(vendor_name, vendor_gstin, invoice_number, invoice_date, itc_blocked, itc_scenario, documents!inner(deleted_at))",
      )
      .eq("user_id", userId)
      // CURRENT run only — reconciliation_results now retains superseded history
      // rows; without this filter every vendor figure doubles as history accrues.
      .eq("is_current", true),
    getVendorContactsMap(userId),
  ])

  const byVendor = new Map<string, Acc>()

  for (const r of (data ?? []) as Record<string, any>[]) {
    const state = r.state as string
    if (state === "duplicate") continue
    // Drop rows whose bill's parent document was soft-deleted (PostgREST nulls the
    // embed under documents!inner; a non-null bill_id with a null bill means deleted).
    if (r.bill_id && !r.bill) continue
    // Keep only in-window (or bill-only) rows, mirroring the rest of the dashboard.
    if (r.matched_period && !win.has(r.matched_period as string)) continue

    const bill = r.bill as { vendor_name?: string; vendor_gstin?: string; invoice_number?: string; invoice_date?: string; itc_blocked?: boolean; itc_scenario?: string | null } | null
    const rawGstin = (bill?.vendor_gstin as string) ?? (r.matched_supplier_gstin as string) ?? null
    // `||` not `??`: matched_supplier_name is often an empty STRING (2A-derived rows),
    // which `??` would keep as a blank name → the vendor renders as a bare GSTIN.
    const name = ((bill?.vendor_name as string) || (r.matched_supplier_name as string) || "").trim() || "Unknown vendor"
    const key = vendorKey(rawGstin, name)

    const tax = Number(r.tax_amount) || 0
    const date = (bill?.invoice_date as string) ?? (r.matched_date as string) ?? null
    const k = dateKey(date) || (r.matched_period ? Number((r.matched_period as string).slice(2) + (r.matched_period as string).slice(0, 2)) * 100 : 0)
    const label = date ?? periodLabelOrNull(r.matched_period as string)
    const invNo = (bill?.invoice_number as string) ?? (r.matched_inum as string) ?? null

    let v = byVendor.get(key)
    if (!v) {
      v = { key, gstin: rawGstin, name, invoiceCount: 0, totalTax: 0, atRiskCount: 0, atRiskTax: 0, blockedTax: 0, blockedCount: 0, rcmTax: 0, rcmCount: 0, unbookedCount: 0, matchedCount: 0, lastKey: 0, lastLabel: null, reprInvoiceNo: null, reprInvoiceDate: null, reprTax: -1 }
      byVendor.set(key, v)
    }
    v.invoiceCount += 1
    v.totalTax += tax
    if (state === "missing_in_2b") {
      if (bill?.itc_blocked) {
        // 17(5)-blocked — the credit isn't claimable even if the vendor files, so it's
        // NOT "at risk to recover" and gets no nudge.
        v.blockedCount += 1; v.blockedTax += tax
      } else if (bill?.itc_scenario === "reverse_charge") {
        // Reverse charge — YOU pay the tax + claim it via your own 3B, not conditional
        // on the vendor filing. Chasing them to "file" this invoice is wrong advice, so
        // it's excluded from at-risk the same way a 17(5)-blocked bill is.
        v.rcmCount += 1; v.rcmTax += tax
      } else if (is164Expired(date, now)) {
        // 16(4) window already passed — the credit is forfeit, so nudging the vendor
        // can't recover it. Excluded from at-risk (no reminder prompt); still counted
        // in invoiceCount/totalTax for visibility.
      } else {
        v.atRiskCount += 1; v.atRiskTax += tax
        if (tax > v.reprTax) { v.reprTax = tax; v.reprInvoiceNo = invNo; v.reprInvoiceDate = date }   // largest CLAIMABLE at-risk invoice
      }
    }
    else if (state === "unbooked") v.unbookedCount += 1
    else if (ATTENTION_OK.has(state)) v.matchedCount += 1
    if (k > v.lastKey) { v.lastKey = k; v.lastLabel = label }
    if (rawGstin && !v.gstin) v.gstin = rawGstin
    // Backfill a real name if the vendor was first seen nameless (rows for one GSTIN
    // group by key, and a 2A-derived row may be seen before the bill row that names it).
    if (v.name === "Unknown vendor" && name !== "Unknown vendor") v.name = name
  }

  const vendors: VendorRow[] = [...byVendor.values()].map((v) => ({
    key: v.key,
    gstin: v.gstin,
    name: v.name,
    invoiceCount: v.invoiceCount,
    totalTax: r2(v.totalTax),
    atRiskCount: v.atRiskCount,
    atRiskTax: r2(v.atRiskTax),
    blockedTax: r2(v.blockedTax),
    blockedCount: v.blockedCount,
    rcmTax: r2(v.rcmTax),
    rcmCount: v.rcmCount,
    unbookedCount: v.unbookedCount,
    matchedCount: v.matchedCount,
    lastActivity: v.lastLabel,
    lastActivityKey: v.lastKey,
    reprInvoiceNo: v.reprInvoiceNo,
    reprInvoiceDate: v.reprInvoiceDate,
    contact: contacts.get(v.key) ?? null,
    // RCM folds into the same "blocked" status as 17(5) — both mean "don't chase this
    // vendor," even though the underlying reason differs (self-pay vs ineligible).
    // The precise split stays available via blockedTax/rcmTax for finer-grained UI.
    status: v.atRiskTax > 0 ? "at_risk" : (v.blockedTax > 0 || v.rcmTax > 0) ? "blocked" : v.unbookedCount > 0 && v.matchedCount === 0 ? "unbooked_only" : "ok",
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
      acc.blockedTax += v.blockedTax
      acc.rcmTax += v.rcmTax
      return acc
    },
    { vendors: 0, atRiskVendors: 0, atRiskTax: 0, atRiskInvoices: 0, blockedTax: 0, rcmTax: 0 },
  )
  totals.atRiskTax = r2(totals.atRiskTax)
  totals.blockedTax = r2(totals.blockedTax)
  totals.rcmTax = r2(totals.rcmTax)

  return { vendors, totals }
}

/** vendorKey → contact, for one user. */
export async function getVendorContactsMap(userId: string): Promise<Map<string, VendorContact>> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("vendor_contacts")
    .select("vendor_gstin, vendor_name, phone, email, opted_out, last_nudged_at, nudge_count, last_reply, last_reply_at, reply_intent")
    .eq("user_id", userId)
  const m = new Map<string, VendorContact>()
  for (const r of data ?? []) {
    const key = vendorKey((r.vendor_gstin as string) ?? null, (r.vendor_name as string) ?? "")
    m.set(key, {
      phone: (r.phone as string) ?? null,
      email: (r.email as string) ?? null,
      optedOut: !!r.opted_out,
      lastNudgedAt: (r.last_nudged_at as string) ?? null,
      nudgeCount: Number(r.nudge_count ?? 0),
      lastReply: (r.last_reply as string) ?? null,
      lastReplyAt: (r.last_reply_at as string) ?? null,
      replyIntent: (r.reply_intent as string) ?? null,
    })
  }
  return m
}

/**
 * Capture/refresh a vendor contact. From invoice OCR (`source:"invoice"`) we only
 * FILL empty fields; from the user we overwrite. Never clobbers a known value with
 * null. Dedup key matches the GSTIN-only unique index (GSTIN-less → keyed on name).
 */
export async function upsertVendorContact(opts: {
  userId: string
  vendorGstin: string | null
  vendorName: string
  phone?: string | null
  email?: string | null
  source: "invoice" | "user"
}): Promise<void> {
  const supabase = createServerClient()
  const gstin = opts.vendorGstin ? (normGstin(opts.vendorGstin) ?? opts.vendorGstin) : null
  const phone = opts.phone?.trim() || null
  const email = opts.email?.trim() || null
  if (!phone && !email && opts.source === "invoice") return // nothing to capture

  let sel = supabase.from("vendor_contacts").select("id, phone, email").eq("user_id", opts.userId)
  sel = gstin ? sel.eq("vendor_gstin", gstin) : sel.is("vendor_gstin", null).eq("vendor_name", opts.vendorName)
  const { data: existing } = await sel.maybeSingle()

  if (existing) {
    const patch: Record<string, unknown> = {}
    if (phone && (opts.source === "user" || !existing.phone)) patch.phone = phone
    if (email && (opts.source === "user" || !existing.email)) patch.email = email
    if (Object.keys(patch).length) await supabase.from("vendor_contacts").update(patch).eq("id", existing.id)
  } else {
    await supabase.from("vendor_contacts").insert({
      user_id: opts.userId,
      vendor_gstin: gstin,
      vendor_name: opts.vendorName,
      phone,
      email,
      source: opts.source,
    })
  }
}
