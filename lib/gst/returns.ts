// Read layer for the "My GST" section — a plain-language window into the GST
// portal for the business owner. Merges the 12-month return triplet we store:
//   GSTR-1  (gstr1_summaries)  → what you SOLD            ("outward")
//   GSTR-3B (gstr3b_summaries) → tax you SETTLED + ITC claimed
//   GSTR-2B (gstr2b_snapshots) → credit AVAILABLE on purchases ("inward")
//
// Everything here is roll-up columns only (no jsonb scan). The owner-facing
// framing lives in the UI; this layer just assembles the numbers + the one
// reconciliation that matters to a non-accountant: does GSTR-1 sales == GSTR-3B
// sales for the month (a mismatch is a classic GSTN notice trigger).

import { createServerClient } from "@/lib/supabase/server"
import { periodLabel } from "@/lib/gst/overview"
import { windowPeriods } from "@/lib/gst/window"
import { getPeriod2bInvoices, type CreditInvoice } from "@/lib/gst/invoices"

/** Indian FY for an MMYYYY period (Apr–Mar). "012026" → "2025-26". */
function fiscalYear(period: string): string {
  const mm = Number(period.slice(0, 2))
  const yyyy = Number(period.slice(2))
  const startYear = mm >= 4 ? yyyy : yyyy - 1
  return `${startYear}-${String(startYear + 1).slice(2)}`
}

function periodKey(p: string): number { return Number(p.slice(2) + p.slice(0, 2)) }
function r2(n: number): number { return Math.round(n * 100) / 100 }
const RECON_TOLERANCE = 1 // ₹ — within a rupee is a match (rounding noise)

/** Section 16(4) deadline: 30 November of the FY following the one the period falls in. */
function deadlineFor(period: string): Date {
  const mm = Number(period.slice(0, 2))
  const yyyy = Number(period.slice(2))
  const startYear = mm >= 4 ? yyyy : yyyy - 1
  return new Date(Date.UTC(startYear + 1, 10, 30)) // month 10 = November (0-based)
}

export interface GstSales {
  taxable: number      // GSTR-1 outward taxable value
  tax: number          // output tax collected (igst+cgst+sgst+cess)
  records: number
  filed: boolean
}
export interface Gst3b {
  outwardTaxable: number   // sales declared in 3B Table 3.1
  outwardTax: number
  claimedItc: number       // 3B Table-4 net ITC claimed
  filed: boolean
}
export interface GstPurchases {
  taxable: number
  itcAvailable: number     // 2B ITC you can claim
  itcUnavailable: number
  docs: number
  suppliers: number
}
export interface GstRecon {
  /** Both GSTR-1 and GSTR-3B present for the period. */
  comparable: boolean
  taxableDiff: number      // GSTR-1 − GSTR-3B outward taxable
  match: boolean           // |diff| within tolerance
}

export interface GstMonth {
  period: string           // MMYYYY
  label: string            // "Jan 2026"
  fy: string
  sales: GstSales | null       // GSTR-1
  return3b: Gst3b | null       // GSTR-3B
  purchases: GstPurchases | null  // GSTR-2B
  recon: GstRecon | null
}

export interface GstReturnsTotals {
  salesTaxable: number     // 12-mo sum of GSTR-1 outward taxable
  outputTax: number        // 12-mo sum of output tax
  itcAvailable: number     // 12-mo sum of 2B ITC available
  itcClaimed: number       // 12-mo sum of 3B claimed ITC
  // Genuinely-recoverable ITC: per-period max(0, 2B available − 3B claimed),
  // counting ONLY periods whose GSTR-3B is FILED and whose Section 16(4) deadline
  // hasn't passed. This is the honest "still on the table" figure — NOT the raw
  // itcAvailable − itcClaimed gap, which conflates not-yet-filed periods and
  // already-forfeited credit with truly claimable credit.
  recoverable: number
}

export interface GstReturns {
  months: GstMonth[]                 // newest first
  totals: GstReturnsTotals
  latest: GstMonth | null            // most recent month with any data
  filingsComplete: number            // months where GSTR-1 + GSTR-3B both filed
  filingsTracked: number             // months we have any portal data for
  mismatches: GstMonth[]             // months where GSTR-1 ≠ GSTR-3B sales
  lastSynced: string | null
}

// ── Month drill-down: every invoice for one period, from all three sources ──────

/** A GSTR-1 B2B sales invoice (what you sold to a registered buyer). */
export interface SalesInvoice {
  id: string
  buyerGstin: string
  invoiceNo: string
  invoiceDate: string        // DD-MM-YYYY (as filed)
  dateKey: number
  placeOfSupply: string
  invoiceValue: number
  taxable: number
  igst: number
  cgst: number
  sgst: number
  cess: number
  totalTax: number
}

/** An uploaded bill (WhatsApp document) dated to this period. */
export interface UploadInvoice {
  id: string
  vendorName: string | null
  invoiceNo: string | null
  invoiceDate: string | null
  docType: string | null
  total: number | null
  itcScenario: string | null
}

export interface MonthInvoices {
  period: string
  label: string
  sales: SalesInvoice[]        // GSTR-1 B2B
  purchases: CreditInvoice[]   // GSTR-2B
  uploads: UploadInvoice[]     // your WhatsApp bills
  counts: { sales: number; purchases: number; uploads: number }
}

function nnum(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : 0
  return Number.isFinite(n) ? n : 0
}
function ddmmyyyyKey(d: string): number {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(d ?? "")
  return m ? Number(m[3] + m[2] + m[1]) : 0
}

/** Navigate the /gstr1/b2b payload to the b2b[] array, defensively. */
function extractGstr1B2b(payload: unknown): Array<Record<string, unknown>> {
  const rp = payload as Record<string, any> | null | undefined
  const b2b = rp?.data?.data?.b2b ?? rp?.data?.b2b ?? rp?.b2b ?? null
  return Array.isArray(b2b) ? b2b : []
}

/** Flatten a stored /gstr1/b2b payload into per-invoice sales rows. GSTR-1 nests
 *  tax inside itms[].itm_det (rt/txval/iamt/camt/samt/csamt), unlike 2B's flat shape. */
function flattenSales(payload: unknown, period: string): SalesInvoice[] {
  const out: SalesInvoice[] = []
  for (const buyer of extractGstr1B2b(payload)) {
    const ctin = String(buyer.ctin ?? "")
    const invs = Array.isArray(buyer.inv) ? buyer.inv : []
    for (const raw of invs as Array<Record<string, unknown>>) {
      const items = Array.isArray(raw.itms) ? raw.itms : []
      let taxable = 0, igst = 0, cgst = 0, sgst = 0, cess = 0
      for (const it of items as Array<Record<string, unknown>>) {
        const det = (it.itm_det ?? {}) as Record<string, unknown>
        taxable += nnum(det.txval)
        igst += nnum(det.iamt); cgst += nnum(det.camt); sgst += nnum(det.samt); cess += nnum(det.csamt)
      }
      const invoiceNo = String(raw.inum ?? "")
      out.push({
        id: `${period}|${ctin}|${invoiceNo}`,
        buyerGstin: ctin,
        invoiceNo,
        invoiceDate: String(raw.idt ?? ""),
        dateKey: ddmmyyyyKey(String(raw.idt ?? "")),
        placeOfSupply: String(raw.pos ?? ""),
        invoiceValue: nnum(raw.val),
        taxable: r2(taxable),
        igst: r2(igst), cgst: r2(cgst), sgst: r2(sgst), cess: r2(cess),
        totalTax: r2(igst + cgst + sgst + cess),
      })
    }
  }
  return out.sort((a, b) => b.dateKey - a.dateKey || b.totalTax - a.totalTax)
}

/** First day (incl.) and next-month first day (excl.) for an MMYYYY period. */
function monthBounds(period: string): { start: string; end: string } {
  const m = Number(period.slice(0, 2)), y = Number(period.slice(2))
  const nm = m === 12 ? 1 : m + 1
  const ny = m === 12 ? y + 1 : y
  const p2 = (n: number) => String(n).padStart(2, "0")
  return { start: `${y}-${p2(m)}-01`, end: `${ny}-${p2(nm)}-01` }
}

/** Every invoice for one period: GSTR-1 sales + 2B purchases + your uploaded bills. */
export async function getMonthInvoices(userId: string, period: string): Promise<MonthInvoices> {
  const supabase = createServerClient()
  const { start, end } = monthBounds(period)

  const [{ data: g1 }, purchases, { data: docs }] = await Promise.all([
    supabase
      .from("gstr1_summaries")
      .select("b2b_payload")
      .eq("user_id", userId).eq("retperiod", period).eq("is_current", true)
      .maybeSingle(),
    getPeriod2bInvoices(userId, period),
    supabase
      .from("document_extractions")
      .select("document_id, vendor_name, invoice_number, invoice_date, document_type, total_amount, itc_scenario")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .eq("status", "done")
      .gte("invoice_date", start)
      .lt("invoice_date", end)
      .order("invoice_date", { ascending: false }),
  ])

  const sales = g1?.b2b_payload ? flattenSales(g1.b2b_payload, period) : []
  const uploads: UploadInvoice[] = (docs ?? []).map((d) => ({
    id: d.document_id as string,
    vendorName: (d.vendor_name as string) ?? null,
    invoiceNo: (d.invoice_number as string) ?? null,
    invoiceDate: (d.invoice_date as string) ?? null,
    docType: (d.document_type as string) ?? null,
    total: d.total_amount === null ? null : Number(d.total_amount),
    itcScenario: (d.itc_scenario as string) ?? null,
  }))

  return {
    period,
    label: periodLabel(period),
    sales,
    purchases,
    uploads,
    counts: { sales: sales.length, purchases: purchases.length, uploads: uploads.length },
  }
}

/** All GSTR-1 outward B2B invoices (the client's filed "1A" sales invoices) across the
 *  rolling window, flattened from each period's stored /gstr1/b2b payload. Newest first. */
export type Gstr1Invoice = SalesInvoice & { period: string; periodLabel: string }
export async function getGstr1Invoices(userId: string): Promise<Gstr1Invoice[]> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gstr1_summaries")
    .select("retperiod, b2b_payload")
    .eq("user_id", userId).eq("is_current", true).in("retperiod", windowPeriods())
  const out: Gstr1Invoice[] = []
  for (const row of data ?? []) {
    const period = String((row as Record<string, unknown>).retperiod ?? "")
    const payload = (row as Record<string, unknown>).b2b_payload
    if (!payload) continue
    for (const s of flattenSales(payload, period)) out.push({ ...s, period, periodLabel: periodLabel(period) })
  }
  return out.sort((a, b) => b.dateKey - a.dateKey || b.totalTax - a.totalTax)
}

export async function getGstReturns(userId: string): Promise<GstReturns> {
  const supabase = createServerClient()
  const window = windowPeriods()
  const [{ data: g1 }, { data: g3b }, { data: g2b }] = await Promise.all([
    supabase
      .from("gstr1_summaries")
      .select("retperiod, outward_taxable, outward_tax, total_records, filed, fetched_at")
      .eq("user_id", userId).eq("is_current", true).in("retperiod", window),
    supabase
      .from("gstr3b_summaries")
      .select("retperiod, outward_taxable, outward_tax, claimed_total, filed")
      .eq("user_id", userId).eq("is_current", true).in("retperiod", window),
    supabase
      .from("gstr2b_snapshots")
      .select("rtnprd, total_taxable, itc_available, itc_unavailable, total_docs, supplier_count, fetched_at")
      .eq("user_id", userId).eq("is_current", true).eq("status", "ready").in("rtnprd", window),
  ])

  let lastSynced: string | null = null
  const note = (iso: unknown) => {
    const s = typeof iso === "string" ? iso : null
    if (s && (!lastSynced || s > lastSynced)) lastSynced = s
  }

  const salesByPeriod = new Map<string, GstSales>()
  for (const r of g1 ?? []) {
    note(r.fetched_at)
    salesByPeriod.set(r.retperiod as string, {
      taxable: Number(r.outward_taxable ?? 0),
      tax: Number(r.outward_tax ?? 0),
      records: Number(r.total_records ?? 0),
      filed: !!r.filed,
    })
  }

  const b3ByPeriod = new Map<string, Gst3b>()
  for (const r of g3b ?? []) {
    b3ByPeriod.set(r.retperiod as string, {
      outwardTaxable: Number(r.outward_taxable ?? 0),
      outwardTax: Number(r.outward_tax ?? 0),
      claimedItc: Number(r.claimed_total ?? 0),
      filed: !!r.filed,
    })
  }

  const purchasesByPeriod = new Map<string, GstPurchases>()
  for (const r of g2b ?? []) {
    note(r.fetched_at)
    purchasesByPeriod.set(r.rtnprd as string, {
      taxable: Number(r.total_taxable ?? 0),
      itcAvailable: Number(r.itc_available ?? 0),
      itcUnavailable: Number(r.itc_unavailable ?? 0),
      docs: Number(r.total_docs ?? 0),
      suppliers: Number(r.supplier_count ?? 0),
    })
  }

  const allPeriods = new Set<string>([
    ...salesByPeriod.keys(), ...b3ByPeriod.keys(), ...purchasesByPeriod.keys(),
  ])

  const months: GstMonth[] = [...allPeriods]
    .map((period) => {
      const sales = salesByPeriod.get(period) ?? null
      const return3b = b3ByPeriod.get(period) ?? null
      const purchases = purchasesByPeriod.get(period) ?? null

      let recon: GstRecon | null = null
      if (sales && return3b) {
        const diff = r2(sales.taxable - return3b.outwardTaxable)
        recon = { comparable: true, taxableDiff: diff, match: Math.abs(diff) <= RECON_TOLERANCE }
      }

      return { period, label: periodLabel(period), fy: fiscalYear(period), sales, return3b, purchases, recon }
    })
    .sort((a, b) => periodKey(b.period) - periodKey(a.period))

  const nowMs = Date.now()
  const totals = months.reduce<GstReturnsTotals>(
    (acc, m) => {
      acc.salesTaxable = r2(acc.salesTaxable + (m.sales?.taxable ?? 0))
      acc.outputTax = r2(acc.outputTax + (m.sales?.tax ?? 0))
      acc.itcAvailable = r2(acc.itcAvailable + (m.purchases?.itcAvailable ?? 0))
      acc.itcClaimed = r2(acc.itcClaimed + (m.return3b?.claimedItc ?? 0))
      // Recoverable: only periods with a FILED 3B and an un-passed 16(4) deadline.
      // (Periods are already in-window from the query filter above.)
      if (m.return3b?.filed && nowMs <= deadlineFor(m.period).getTime()) {
        const gap = (m.purchases?.itcAvailable ?? 0) - (m.return3b.claimedItc ?? 0)
        if (gap > 0) acc.recoverable = r2(acc.recoverable + gap)
      }
      return acc
    },
    { salesTaxable: 0, outputTax: 0, itcAvailable: 0, itcClaimed: 0, recoverable: 0 },
  )

  const filingsComplete = months.filter((m) => m.sales?.filed && m.return3b?.filed).length
  const mismatches = months.filter((m) => m.recon?.comparable && !m.recon.match)

  return {
    months,
    totals,
    latest: months[0] ?? null,
    filingsComplete,
    filingsTracked: months.length,
    mismatches,
    lastSynced,
  }
}
