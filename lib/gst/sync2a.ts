// GSTR-2A — the LIVE, during-the-month inward view. Refreshed DAILY (vs 2B which
// is generated once ~14th and refreshed monthly). Pulls the current + previous
// period's 2A b2b + cdn (credit/debit notes), rolls it up, and upserts one live
// row per period.
//
// 2A SHAPE IS UNVERIFIED against production — kept defensive. 2A typically nests
// per-rate line items under inv.itms[].itm_det (iamt/camt/samt/csamt), unlike 2B's
// flat inv fields; invoiceTotals() handles both. The cdn section carries the same
// itm_det shape under nt[] with a typ ('C' credit = signed negative, like 2B's
// cdnr). raw_payload retains BOTH sections (b2b in the envelope + cdn under `_cdn`)
// so the supplier drill-down, reconcile candidate pool, and any extractor
// correction all work without a re-pull.

import { createServerClient } from "@/lib/supabase/server"
import { getProvider } from "@/lib/gst"
import { GstError } from "@/lib/gst/errors"
import { loadContext } from "@/lib/gst/auth"
import { inWindow } from "@/lib/gst/window"
import { istPeriod } from "@/lib/ist"
import { scheduleReconcile } from "@/lib/gst/reconcile"

function num(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : 0
  return Number.isFinite(n) ? n : 0
}
function r2(n: number): number { return Math.round(n * 100) / 100 }
function rec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null
}

/** Current + previous IST return period (MMYYYY) — 2A's live window. IST-anchored
 *  (see ist.ts) so it doesn't lag a month in the 5.5h after IST midnight on the 1st. */
export function current2aPeriods(now: Date = new Date()): string[] {
  return [istPeriod(now, 0), istPeriod(now, -1)]
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
export function periodLabel(p: string): string {
  if (!/^\d{6}$/.test(p)) return p
  const mm = Number(p.slice(0, 2)), yyyy = p.slice(2)
  return `${MONTHS[mm - 1] ?? p.slice(0, 2)} ${yyyy}`
}

interface Supplier { ctin: string; trdnm: string; supfildt: string; inv: unknown[] }

/** Pull the b2b supplier array out of a /gstr2a/b2b payload (raw.data.b2b or raw.b2b). */
function parse2aB2b(raw: unknown): Supplier[] {
  const root = rec(raw)
  const data = rec(root?.data) ?? root
  const arr = data?.b2b
  if (!Array.isArray(arr)) return []
  return arr.map((s) => {
    const o = rec(s) ?? {}
    // Confirmed live (06AAJCV6335K1ZX, May'26): 2A b2b suppliers carry NO trdnm
    // (name falls back to GSTIN) and the GSTR-1 filing date is `fldtr1` (not supfildt).
    return {
      ctin: String(o.ctin ?? ""),
      trdnm: String(o.trdnm ?? ""),
      supfildt: String(o.supfildt ?? o.fldtr1 ?? ""),
      inv: Array.isArray(o.inv) ? o.inv : [],
    }
  })
}

/** Pull the cdn (credit/debit note) supplier array from a /gstr2a/cdn payload
 *  (raw.data.cdn or raw.cdn). Each supplier carries `nt[]` notes. */
function parse2aCdn(raw: unknown): Array<Record<string, unknown>> {
  const root = rec(raw)
  const data = rec(root?.data) ?? root
  const arr = data?.cdn
  if (!Array.isArray(arr)) return []
  return arr.filter((s): s is Record<string, unknown> => !!rec(s))
}

/** One 2A credit/debit note's SIGNED totals. A 'C' credit note reduces ITC
 *  (negative); a 'D' debit note adds it — matching 2B's flattenCdnr sign rule.
 *  Notes carry the same itm_det rate breakup as invoices, so invoiceTotals reads
 *  the magnitude and we apply the sign. */
function noteTotals(nt: unknown): { txval: number; igst: number; cgst: number; sgst: number; cess: number; tax: number } {
  const o = rec(nt) ?? {}
  const sign = String(o.typ ?? o.ntty ?? "").toUpperCase() === "C" ? -1 : 1
  const b = invoiceTotals(nt)
  return { txval: sign * b.txval, igst: sign * b.igst, cgst: sign * b.cgst, sgst: sign * b.sgst, cess: sign * b.cess, tax: sign * b.tax }
}

/** One invoice's totals — 2A nests rate-wise items in itms[].itm_det; fall back to flat. */
function invoiceTotals(inv: unknown): { txval: number; igst: number; cgst: number; sgst: number; cess: number; tax: number } {
  const o = rec(inv) ?? {}
  let txval = 0, igst = 0, cgst = 0, sgst = 0, cess = 0
  const itms = Array.isArray(o.itms) ? o.itms : null
  if (itms) {
    for (const it of itms) {
      const d = rec(rec(it)?.itm_det) ?? rec(it) ?? {}
      txval += num(d.txval); igst += num(d.iamt ?? d.igst); cgst += num(d.camt ?? d.cgst)
      sgst += num(d.samt ?? d.sgst); cess += num(d.csamt ?? d.cess)
    }
  } else {
    txval = num(o.txval); igst = num(o.iamt ?? o.igst); cgst = num(o.camt ?? o.cgst)
    sgst = num(o.samt ?? o.sgst); cess = num(o.cess ?? o.csamt)
  }
  return { txval, igst, cgst, sgst, cess, tax: igst + cgst + sgst + cess }
}

interface Rollup {
  supplierCount: number; totalDocs: number; totalTaxable: number
  totalCgst: number; totalSgst: number; totalIgst: number; totalCess: number; totalTax: number
}
function emptyRoll(): Rollup {
  return { supplierCount: 0, totalDocs: 0, totalTaxable: 0, totalCgst: 0, totalSgst: 0, totalIgst: 0, totalCess: 0, totalTax: 0 }
}
/** Roll up b2b invoices + cdn notes into one signed summary. cdn notes net against
 *  b2b (a credit note carries negative tax) exactly as 2B's cdnr does in
 *  getCreditData, so the 2A headline reflects NET available ITC. Supplier count is
 *  deduped by GSTIN across both sections (a supplier appearing in both isn't
 *  double-counted). */
function summarize2a(suppliers: Supplier[], cdnSuppliers: Array<Record<string, unknown>> = []): Rollup {
  const r = emptyRoll()
  const seenCtin = new Set<string>()
  for (const s of suppliers) {
    if (s.inv.length && s.ctin) seenCtin.add(s.ctin)
    for (const inv of s.inv) {
      const t = invoiceTotals(inv)
      r.totalDocs++
      r.totalTaxable += t.txval; r.totalIgst += t.igst; r.totalCgst += t.cgst
      r.totalSgst += t.sgst; r.totalCess += t.cess; r.totalTax += t.tax
    }
  }
  for (const sup of cdnSuppliers) {
    const ctin = String(sup.ctin ?? "")
    const notes = Array.isArray(sup.nt) ? sup.nt : []
    if (notes.length && ctin) seenCtin.add(ctin)
    for (const nt of notes) {
      const t = noteTotals(nt)
      r.totalDocs++
      r.totalTaxable += t.txval; r.totalIgst += t.igst; r.totalCgst += t.cgst
      r.totalSgst += t.sgst; r.totalCess += t.cess; r.totalTax += t.tax
    }
  }
  r.supplierCount = seenCtin.size
  for (const k of Object.keys(r) as (keyof Rollup)[]) {
    if (k !== "supplierCount" && k !== "totalDocs") r[k] = r2(r[k])
  }
  return r
}

/** Returns true when this upsert brought CHANGED data (new period, or the rollup
 *  moved) — the signal that a vendor filed something new, i.e. worth re-reconciling. */
async function upsert2a(
  supabase: ReturnType<typeof createServerClient>,
  userId: string, gstin: string, retperiod: string, raw: unknown, roll: Rollup,
): Promise<boolean> {
  const { data: existing } = await supabase
    .from("gstr2a_snapshots").select("id, total_docs, total_tax")
    .eq("user_id", userId).eq("gstin", gstin).eq("retperiod", retperiod).maybeSingle()
  const payload = {
    raw_payload: (raw && typeof raw === "object") ? raw : {},
    supplier_count: roll.supplierCount, total_docs: roll.totalDocs,
    total_taxable: roll.totalTaxable, total_cgst: roll.totalCgst, total_sgst: roll.totalSgst,
    total_igst: roll.totalIgst, total_cess: roll.totalCess, total_tax: roll.totalTax,
    fetched_at: new Date().toISOString(),
  }
  if (existing) {
    // Changed if the doc count or tax total moved (a new supplier invoice landed).
    const changed = Number(existing.total_docs ?? 0) !== roll.totalDocs
      || Math.abs(Number(existing.total_tax ?? 0) - roll.totalTax) > 0.5
    await supabase.from("gstr2a_snapshots").update(payload).eq("id", existing.id)
    return changed
  }
  const { error } = await supabase.from("gstr2a_snapshots").insert({ user_id: userId, gstin, retperiod, ...payload })
  if (error && error.code !== "23505") throw new Error(`gstr2a_snapshots insert failed (${retperiod}): ${error.message}`)
  return roll.totalDocs > 0 // a brand-new period with docs is "changed"
}

export interface Sync2aResult {
  gstin: string
  periods: { retperiod: string; status: "ready" | "no_data" | "error"; suppliers?: number; docs?: number; error?: string }[]
}

export async function sync2aByGstin(gstin: string): Promise<Sync2aResult> {
  const supabase = createServerClient()
  const { data } = await supabase.from("gst_credentials").select("user_id").eq("gstin", gstin.trim().toUpperCase()).maybeSingle()
  if (!data?.user_id) throw new GstError("auth_required", `no GST session for ${gstin}`)
  return sync2aForUser(data.user_id as string)
}

/** Refresh the live 2A for the current + previous period. */
export async function sync2aForUser(userId: string, opts: { periods?: string[] } = {}): Promise<Sync2aResult> {
  const ctx = await loadContext(userId)
  if (!ctx) throw new GstError("auth_required", "No active GST session — connect or reconnect first.")

  const provider = getProvider()
  const supabase = createServerClient()
  const periods = opts.periods ?? current2aPeriods()
  const tag = `[2a/sync] user=${userId} gstin=${ctx.gstin}`
  const results: Sync2aResult["periods"] = []
  let changed = false

  for (const retperiod of periods) {
    try {
      const page = await provider.fetch2A(ctx, "b2b", retperiod)
      const suppliers = parse2aB2b(page.raw)

      // Credit/debit notes (cdn) — additive and non-fatal: b2b already succeeded, so
      // a cdn fetch error/no_data must not fail the period. Stored under `_cdn` so
      // reconcile can build note candidates and the rollup can net them (signed).
      let cdnSuppliers: Array<Record<string, unknown>> = []
      try {
        const cdnPage = await provider.fetch2A(ctx, "cdn", retperiod)
        cdnSuppliers = parse2aCdn(cdnPage.raw)
      } catch (ce) {
        if (!(ce instanceof GstError && ce.kind === "no_data")) {
          console.warn(`${tag} ${retperiod}: cdn fetch non-fatal error — ${ce instanceof Error ? ce.message : String(ce)}`)
        }
      }

      const roll = summarize2a(suppliers, cdnSuppliers)
      // Composite payload: preserve the b2b envelope verbatim (so parse2aB2b/getLive2a
      // behave identically) and attach cdn suppliers under `_cdn`.
      const stored = { ...(rec(page.raw) ?? {}), _cdn: cdnSuppliers }
      if (await upsert2a(supabase, userId, ctx.gstin, retperiod, stored, roll)) changed = true
      console.log(`${tag} ${retperiod}: ${roll.supplierCount} suppliers, ${roll.totalDocs} docs (${cdnSuppliers.length} cdn), tax=${roll.totalTax}`)
      results.push({ retperiod, status: roll.totalDocs > 0 ? "ready" : "no_data", suppliers: roll.supplierCount, docs: roll.totalDocs })
    } catch (e) {
      if (e instanceof GstError && e.kind === "no_data") {
        await upsert2a(supabase, userId, ctx.gstin, retperiod, {}, emptyRoll())
        console.log(`${tag} ${retperiod}: no data yet`)
        results.push({ retperiod, status: "no_data", suppliers: 0, docs: 0 })
      } else {
        const msg = e instanceof Error ? e.message : String(e)
        console.error(`${tag} ${retperiod}: FAILED — ${msg}`)
        results.push({ retperiod, status: "error", error: msg })
      }
    }
  }

  // A vendor filed something new in 2A → re-match (a previously at-risk bill may
  // now land). Debounced + mutex-safe; skipped on no-op daily syncs where nothing moved.
  if (changed) scheduleReconcile(userId, "2A update")

  return { gstin: ctx.gstin, periods: results }
}

// ── Dashboard read ───────────────────────────────────────────────────
export interface Live2aSupplier {
  gstin: string; name: string; invoiceCount: number; taxable: number; tax: number; lastFiled: string | null
}
export interface Live2a {
  gstin: string | null
  period: string | null
  label: string | null
  lastRefreshed: string | null
  totals: { suppliers: number; docs: number; taxable: number; tax: number }
  suppliers: Live2aSupplier[]
  /** All synced periods (for context / a switcher). */
  available: { period: string; label: string; docs: number }[]
  /** Subset of `available` that is selectable on the live view (in-window or the
   *  current period sync2a writes) — newest first. For an optional UI period switcher. */
  eligible: { period: string; label: string; docs: number }[]
  empty: boolean
}

interface Snap2aRow {
  retperiod: string; gstin: string; raw_payload: unknown; fetched_at: string | null
  supplier_count: number | null; total_docs: number | null
  total_taxable: number | string | null; total_tax: number | string | null
}

export async function getLive2a(userId: string): Promise<Live2a> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gstr2a_snapshots")
    .select("retperiod, gstin, raw_payload, fetched_at, supplier_count, total_docs, total_taxable, total_tax")
    .eq("user_id", userId)
  // Sort chronologically in JS — retperiod is TEXT "MMYYYY", so a DB string sort is
  // NOT chronological across a year boundary ("122026" string-outranks "012027"
  // through "112027", which would pin the live view to last December for 11 months).
  const chronoKey = (p: string) => Number(`${p.slice(2)}${p.slice(0, 2)}`) || 0
  const rows = ((data ?? []) as Snap2aRow[]).sort((a, b) => chronoKey(b.retperiod) - chronoKey(a.retperiod))

  const available = rows.map((r) => ({ period: r.retperiod, label: periodLabel(r.retperiod), docs: Number(r.total_docs ?? 0) }))
  // Eligible = in the rolling read window (ends at the previous completed month) OR the
  // CURRENT period that sync2a actively writes. inWindow() intentionally ends one month
  // back (other sections depend on that); without the current-period escape hatch the
  // current month's 2A row could never be selected, leaving the live view permanently a
  // month behind once it starts receiving docs.
  const currentPeriod = current2aPeriods()[0]
  const isEligible = (r: Snap2aRow) => inWindow(r.retperiod) || r.retperiod === currentPeriod
  // Prefer the most recent ELIGIBLE period that actually has docs; this keeps stale
  // out-of-window 2A periods (rows are MMYYYY-sorted desc) from surfacing on the live
  // view. Fall back to the newest eligible row, then the newest row overall. So the
  // current month surfaces once it has docs, but falls back to the previous month while
  // still empty (and the out-of-window seed period stays suppressed).
  const eligibleRows = rows.filter(isEligible)
  const chosen = eligibleRows.find((r) => Number(r.total_docs ?? 0) > 0)
    ?? eligibleRows[0] ?? rows.find((r) => Number(r.total_docs ?? 0) > 0) ?? rows[0] ?? null
  const eligible = eligibleRows.map((r) => ({ period: r.retperiod, label: periodLabel(r.retperiod), docs: Number(r.total_docs ?? 0) }))

  if (!chosen) {
    return { gstin: rows[0]?.gstin ?? null, period: null, label: null, lastRefreshed: null,
      totals: { suppliers: 0, docs: 0, taxable: 0, tax: 0 }, suppliers: [], available, eligible, empty: true }
  }

  const suppliers: Live2aSupplier[] = parse2aB2b(chosen.raw_payload)
    .map((s) => {
      let taxable = 0, tax = 0
      for (const inv of s.inv) { const t = invoiceTotals(inv); taxable += t.txval; tax += t.tax }
      return {
        gstin: s.ctin, name: s.trdnm || s.ctin || "Unknown supplier",
        invoiceCount: s.inv.length, taxable: r2(taxable), tax: r2(tax),
        lastFiled: s.supfildt || null,
      }
    })
    .filter((s) => s.invoiceCount > 0)
    .sort((a, b) => b.tax - a.tax)

  return {
    gstin: chosen.gstin,
    period: chosen.retperiod,
    label: periodLabel(chosen.retperiod),
    lastRefreshed: chosen.fetched_at,
    totals: {
      suppliers: Number(chosen.supplier_count ?? suppliers.length),
      docs: Number(chosen.total_docs ?? 0),
      taxable: Number(chosen.total_taxable ?? 0),
      tax: Number(chosen.total_tax ?? 0),
    },
    suppliers,
    available,
    eligible,
    empty: Number(chosen.total_docs ?? 0) === 0,
  }
}
