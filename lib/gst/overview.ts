// Read layer for the dashboard's 12-month ITC overview. Reads only the current,
// ready snapshots (cheap roll-up columns — no jsonb scan) and aggregates them.

import { cache } from "react"
import { createServerClient } from "@/lib/supabase/server"
import { windowPeriods } from "@/lib/gst/window"

export interface PeriodOverview {
  rtnprd: string          // MMYYYY
  label: string           // "Jan 2026"
  gendt: string | null
  supplierCount: number
  totalDocs: number
  totalTaxable: number
  itcAvailable: number
  itcUnavailable: number
  fetchedAt: string | null
}

export interface ItcOverview {
  periods: PeriodOverview[]   // newest first
  totals: {
    months: number
    /** Σ per-period supplier_count — a supplier active in 3 months counts 3 times.
     *  Named to say so. For DISTINCT suppliers use getCreditData().kpis.supplierCount
     *  (across 2B invoices) or getVendors().totals.vendors (recon activity). */
    supplierMonths: number
    docs: number
    taxable: number
    itcAvailable: number
    itcUnavailable: number
  }
  latestPeriod: string | null
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "012026" → "Jan 2026". */
export function periodLabel(rtnprd: string): string {
  if (!/^\d{6}$/.test(rtnprd)) return rtnprd
  const mm = Number(rtnprd.slice(0, 2))
  const yyyy = rtnprd.slice(2)
  return `${MONTHS[mm - 1] ?? rtnprd.slice(0, 2)} ${yyyy}`
}

/** Chronological key for an MMYYYY string (sortable as a number). */
function periodKey(rtnprd: string): number {
  return Number(rtnprd.slice(2) + rtnprd.slice(0, 2))
}

// cache(): the Overview composes this read twice (directly + via getEligibleClaimable);
// React cache dedupes it to one query per server request.
export const getItcOverview = cache(async (userId: string): Promise<ItcOverview> => {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gstr2b_snapshots")
    .select("rtnprd, gendt, supplier_count, total_docs, total_taxable, itc_available, itc_unavailable, fetched_at")
    .eq("user_id", userId)
    .eq("is_current", true)
    .eq("status", "ready")
    .in("rtnprd", windowPeriods())

  const rows = data ?? []
  const periods: PeriodOverview[] = rows
    .map((r) => ({
      rtnprd: r.rtnprd as string,
      label: periodLabel(r.rtnprd as string),
      gendt: (r.gendt as string) ?? null,
      supplierCount: Number(r.supplier_count ?? 0),
      totalDocs: Number(r.total_docs ?? 0),
      totalTaxable: Number(r.total_taxable ?? 0),
      itcAvailable: Number(r.itc_available ?? 0),
      itcUnavailable: Number(r.itc_unavailable ?? 0),
      fetchedAt: (r.fetched_at as string) ?? null,
    }))
    .sort((a, b) => periodKey(b.rtnprd) - periodKey(a.rtnprd)) // newest first

  const totals = periods.reduce(
    (acc, p) => {
      acc.supplierMonths += p.supplierCount
      acc.docs += p.totalDocs
      acc.taxable += p.totalTaxable
      acc.itcAvailable += p.itcAvailable
      acc.itcUnavailable += p.itcUnavailable
      return acc
    },
    { months: periods.length, supplierMonths: 0, docs: 0, taxable: 0, itcAvailable: 0, itcUnavailable: 0 },
  )

  return { periods, totals, latestPeriod: periods[0]?.rtnprd ?? null }
})
