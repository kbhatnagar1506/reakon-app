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

export async function getGstReturns(userId: string): Promise<GstReturns> {
  const supabase = createServerClient()
  const [{ data: g1 }, { data: g3b }, { data: g2b }] = await Promise.all([
    supabase
      .from("gstr1_summaries")
      .select("retperiod, outward_taxable, outward_tax, total_records, filed, fetched_at")
      .eq("user_id", userId).eq("is_current", true),
    supabase
      .from("gstr3b_summaries")
      .select("retperiod, outward_taxable, outward_tax, claimed_total, filed")
      .eq("user_id", userId).eq("is_current", true),
    supabase
      .from("gstr2b_snapshots")
      .select("rtnprd, total_taxable, itc_available, itc_unavailable, total_docs, supplier_count, fetched_at")
      .eq("user_id", userId).eq("is_current", true).eq("status", "ready"),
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

  const totals = months.reduce<GstReturnsTotals>(
    (acc, m) => {
      acc.salesTaxable = r2(acc.salesTaxable + (m.sales?.taxable ?? 0))
      acc.outputTax = r2(acc.outputTax + (m.sales?.tax ?? 0))
      acc.itcAvailable = r2(acc.itcAvailable + (m.purchases?.itcAvailable ?? 0))
      acc.itcClaimed = r2(acc.itcClaimed + (m.return3b?.claimedItc ?? 0))
      return acc
    },
    { salesTaxable: 0, outputTax: 0, itcAvailable: 0, itcClaimed: 0 },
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
