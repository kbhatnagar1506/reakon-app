// Invoice-level read layer for the ITC tracking UI. Flattens the stored 2B
// raw_payload (docdata.b2b) into normalized per-invoice rows, plus supplier
// roll-ups, a 12-month trend, IMS breakdown, and headline KPIs — everything the
// /dashboard/credit page renders, computed server-side in one pass.

import { createServerClient } from "@/lib/supabase/server"
import { periodLabel } from "@/lib/gst/overview"
import { windowPeriods } from "@/lib/gst/window"

export interface CreditInvoice {
  id: string                 // synthetic stable key: period|ctin|inum
  period: string             // MMYYYY
  periodLabel: string        // "Jan 2026"
  supplierGstin: string
  supplierName: string
  invoiceNo: string
  invoiceDate: string        // DD-MM-YYYY (as filed)
  dateKey: number            // YYYYMMDD for sorting
  invoiceValue: number
  taxable: number
  igst: number
  cgst: number
  sgst: number
  cess: number
  totalTax: number
  itcAvailable: boolean
  itcReason: string          // rsn — why ITC unavailable, when flagged
  imsStatus: ImsStatus
  filedDate: string          // supfildt — when the supplier filed
}

export type ImsStatus = "accepted" | "rejected" | "pending" | "no_action"

export interface SupplierRollup {
  gstin: string
  name: string
  invoiceCount: number
  totalTax: number
  itcAvailable: number
  periods: number
}

export interface TrendPoint {
  period: string
  label: string        // "Jan"
  fullLabel: string    // "Jan 2026"
  itcAvailable: number
  itcUnavailable: number
  invoices: number
}

export interface CreditKpis {
  totalItc: number
  itcUnavailable: number
  taxable: number
  invoiceCount: number
  supplierCount: number
  months: number
  ims: { accepted: number; rejected: number; pending: number; noAction: number }
}

export interface CreditData {
  invoices: CreditInvoice[]
  trend: TrendPoint[]
  suppliers: SupplierRollup[]
  periods: { value: string; label: string }[]
  kpis: CreditKpis
  lastSynced: string | null
}

function num(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : 0
  return Number.isFinite(n) ? n : 0
}

function r2(n: number): number {
  return Math.round(n * 100) / 100
}

/** Navigate the (double-nested) 2B envelope to docdata.b2b, defensively. */
function extractB2b(rawPayload: unknown): Array<Record<string, unknown>> {
  const rp = rawPayload as Record<string, any> | null | undefined
  const docdata =
    rp?.data?.data?.docdata ?? rp?.data?.docdata ?? rp?.docdata ?? null
  const b2b = docdata?.b2b
  return Array.isArray(b2b) ? b2b : []
}

function mapIms(raw: unknown): ImsStatus {
  switch (String(raw ?? "").toUpperCase()) {
    case "A": return "accepted"
    case "R": return "rejected"
    case "P": return "pending"
    default:  return "no_action"
  }
}

/** "14-01-2026" → 20260114 (sortable). */
function dateKey(ddmmyyyy: string): number {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(ddmmyyyy ?? "")
  if (!m) return 0
  return Number(m[3] + m[2] + m[1])
}

function periodKey(rtnprd: string): number {
  return Number(rtnprd.slice(2) + rtnprd.slice(0, 2))
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** Flatten one snapshot's raw_payload into per-invoice rows (for the month drill-down). */
function flatten2b(rawPayload: unknown, period: string): CreditInvoice[] {
  const label = periodLabel(period)
  const out: CreditInvoice[] = []
  for (const supplier of extractB2b(rawPayload)) {
    const ctin = String(supplier.ctin ?? "")
    const name = String(supplier.trdnm ?? "") || ctin || "Unknown supplier"
    const filedDate = String(supplier.supfildt ?? "")
    const invs = Array.isArray(supplier.inv) ? supplier.inv : []
    for (const raw of invs as Array<Record<string, unknown>>) {
      const igst = num(raw.igst), cgst = num(raw.cgst), sgst = num(raw.sgst), cess = num(raw.cess)
      const invoiceNo = String(raw.inum ?? "")
      out.push({
        id: `${period}|${ctin}|${invoiceNo}`,
        period, periodLabel: label,
        supplierGstin: ctin, supplierName: name,
        invoiceNo, invoiceDate: String(raw.dt ?? ""), dateKey: dateKey(String(raw.dt ?? "")),
        invoiceValue: num(raw.val), taxable: num(raw.txval),
        igst, cgst, sgst, cess, totalTax: r2(igst + cgst + sgst + cess),
        itcAvailable: String(raw.itcavl ?? "").toUpperCase() === "Y",
        itcReason: String(raw.rsn ?? ""), imsStatus: mapIms(raw.imsStatus), filedDate,
      })
    }
  }
  return out.sort((a, b) => b.dateKey - a.dateKey || b.totalTax - a.totalTax)
}

/** Per-invoice 2B (purchase) list for ONE period — the drill-down's purchases tab. */
export async function getPeriod2bInvoices(userId: string, period: string): Promise<CreditInvoice[]> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gstr2b_snapshots")
    .select("raw_payload")
    .eq("user_id", userId).eq("rtnprd", period)
    .eq("is_current", true).eq("status", "ready")
    .maybeSingle()
  return data ? flatten2b(data.raw_payload, period) : []
}

export async function getCreditData(userId: string): Promise<CreditData> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gstr2b_snapshots")
    .select("rtnprd, fetched_at, raw_payload")
    .eq("user_id", userId)
    .eq("is_current", true)
    .eq("status", "ready")
    .in("rtnprd", windowPeriods())

  const rows = data ?? []
  const invoices: CreditInvoice[] = []
  const trendByPeriod = new Map<string, TrendPoint>()
  const supplierMap = new Map<string, SupplierRollup & { _periods: Set<string> }>()
  let lastSynced: string | null = null

  for (const row of rows) {
    const period = row.rtnprd as string
    const fetchedAt = (row.fetched_at as string) ?? null
    if (fetchedAt && (!lastSynced || fetchedAt > lastSynced)) lastSynced = fetchedAt

    const mm = Number(period.slice(0, 2))
    const trend: TrendPoint = {
      period,
      label: SHORT_MONTHS[mm - 1] ?? period.slice(0, 2),
      fullLabel: periodLabel(period),
      itcAvailable: 0,
      itcUnavailable: 0,
      invoices: 0,
    }

    for (const supplier of extractB2b(row.raw_payload)) {
      const ctin = String(supplier.ctin ?? "")
      const name = String(supplier.trdnm ?? "") || ctin || "Unknown supplier"
      const filedDate = String(supplier.supfildt ?? "")
      const invs = Array.isArray(supplier.inv) ? supplier.inv : []

      for (const raw of invs as Array<Record<string, unknown>>) {
        const igst = num(raw.igst), cgst = num(raw.cgst), sgst = num(raw.sgst), cess = num(raw.cess)
        const totalTax = r2(igst + cgst + sgst + cess)
        const itcAvailable = String(raw.itcavl ?? "").toUpperCase() === "Y"
        const invoiceNo = String(raw.inum ?? "")

        invoices.push({
          id: `${period}|${ctin}|${invoiceNo}`,
          period,
          periodLabel: trend.fullLabel,
          supplierGstin: ctin,
          supplierName: name,
          invoiceNo,
          invoiceDate: String(raw.dt ?? ""),
          dateKey: dateKey(String(raw.dt ?? "")),
          invoiceValue: num(raw.val),
          igst, cgst, sgst, cess,
          taxable: num(raw.txval),
          totalTax,
          itcAvailable,
          itcReason: String(raw.rsn ?? ""),
          imsStatus: mapIms(raw.imsStatus),
          filedDate,
        })

        trend.invoices++
        if (itcAvailable) trend.itcAvailable = r2(trend.itcAvailable + totalTax)
        else trend.itcUnavailable = r2(trend.itcUnavailable + totalTax)

        const s = supplierMap.get(ctin) ?? { gstin: ctin, name, invoiceCount: 0, totalTax: 0, itcAvailable: 0, periods: 0, _periods: new Set<string>() }
        s.invoiceCount++
        s.totalTax = r2(s.totalTax + totalTax)
        if (itcAvailable) s.itcAvailable = r2(s.itcAvailable + totalTax)
        s._periods.add(period)
        supplierMap.set(ctin, s)
      }
    }

    trendByPeriod.set(period, trend)
  }

  // Sort: invoices newest first; trend chronological; suppliers by tax desc.
  invoices.sort((a, b) => b.dateKey - a.dateKey || b.totalTax - a.totalTax)

  const trend = [...trendByPeriod.values()].sort((a, b) => periodKey(a.period) - periodKey(b.period))

  const suppliers: SupplierRollup[] = [...supplierMap.values()]
    .map(({ _periods, ...s }) => ({ ...s, periods: _periods.size }))
    .sort((a, b) => b.totalTax - a.totalTax)

  const periods = [...trendByPeriod.keys()]
    .sort((a, b) => periodKey(b) - periodKey(a))
    .map((p) => ({ value: p, label: periodLabel(p) }))

  const kpis: CreditKpis = {
    totalItc: r2(invoices.filter((i) => i.itcAvailable).reduce((s, i) => s + i.totalTax, 0)),
    itcUnavailable: r2(invoices.filter((i) => !i.itcAvailable).reduce((s, i) => s + i.totalTax, 0)),
    taxable: r2(invoices.reduce((s, i) => s + i.taxable, 0)),
    invoiceCount: invoices.length,
    supplierCount: supplierMap.size,
    months: trend.length,
    ims: {
      accepted: invoices.filter((i) => i.imsStatus === "accepted").length,
      rejected: invoices.filter((i) => i.imsStatus === "rejected").length,
      pending: invoices.filter((i) => i.imsStatus === "pending").length,
      noAction: invoices.filter((i) => i.imsStatus === "no_action").length,
    },
  }

  return { invoices, trend, suppliers, periods, kpis, lastSynced }
}
