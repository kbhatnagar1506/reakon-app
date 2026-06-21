// 12-month GSTR-2B sync: fetch each of the last N return periods, roll up the
// invoice totals, and persist a versioned snapshot per period. Backs the
// dashboard's ITC overview so page loads never re-hit the GSP.
//
// Periods that aren't generated yet / filed nothing come back as a typed GstError
// (no_data / generating) — we record/skip them and keep going, never aborting the
// whole sweep. Only successful pulls are persisted as `ready`.

import { createServerClient } from "@/lib/supabase/server"
import { getProvider } from "@/lib/gst"
import { GstError } from "@/lib/gst/errors"
import { loadContext } from "@/lib/gst/auth"

export type PeriodSyncStatus =
  | "ready"        // pulled + persisted
  | "unchanged"    // same chksum, no-op
  | "no_data"      // benign — taxpayer filed nothing / period not filed yet
  | "generating"   // 2B still being generated upstream — retry later
  | "transient"    // network / rate-limit / 5xx — safe to retry
  | "auth_error"   // session expired or missing — needs re-OTP
  | "config_error" // bad creds / IP not allowlisted — alert ops, NOT the taxpayer
  | "error"        // bad_request / gsp_error / unknown — genuine failure

export interface PeriodSyncResult {
  rtnprd: string
  status: PeriodSyncStatus
  /** The underlying GstError kind, when the period failed — for ops triage. */
  kind?: string
  docs?: number
  itcAvailable?: number
  error?: string
}

/** Map a typed GstError to the period's sync status (distinct buckets, not all "error"). */
function statusForGstError(e: GstError): PeriodSyncStatus {
  if (e.kind === "no_data") return "no_data"
  if (e.kind === "generating") return "generating"
  if (e.isAuth) return "auth_error"
  if (e.kind === "config_error") return "config_error"
  if (e.isTransient) return "transient"
  return "error"
}

export interface SyncResult {
  gstin: string
  periods: PeriodSyncResult[]
  readyCount: number
  claimedCount?: number
}

interface Rollup {
  supplierCount: number
  totalDocs: number
  totalTaxable: number
  totalCgst: number
  totalSgst: number
  totalIgst: number
  totalCess: number
  itcAvailable: number
  itcUnavailable: number
}

function num(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : 0
  return Number.isFinite(n) ? n : 0
}

function r2(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * The last `n` return periods as MMYYYY, newest first, ending with the most
 * recent COMPLETED month (the current month's 2B is never generated yet).
 */
export function lastNPeriods(n: number, now: Date = new Date()): string[] {
  const out: string[] = []
  // Start at the first day of the previous month, in UTC, to avoid TZ drift.
  let d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  for (let i = 0; i < n; i++) {
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0")
    out.push(`${mm}${d.getUTCFullYear()}`)
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))
  }
  return out
}

/** Roll up the b2b section of a 2B docdata payload (v1: b2b only). */
export function summarize2b(docdata: unknown): Rollup {
  const r: Rollup = {
    supplierCount: 0, totalDocs: 0, totalTaxable: 0,
    totalCgst: 0, totalSgst: 0, totalIgst: 0, totalCess: 0,
    itcAvailable: 0, itcUnavailable: 0,
  }
  const dd = docdata as { b2b?: Array<{ inv?: unknown[] }> } | null | undefined
  const b2b = Array.isArray(dd?.b2b) ? dd!.b2b : []
  for (const supplier of b2b) {
    const invs = Array.isArray(supplier?.inv) ? supplier.inv : []
    if (invs.length) r.supplierCount++
    for (const raw of invs) {
      const inv = raw as Record<string, unknown>
      r.totalDocs++
      r.totalTaxable += num(inv.txval)
      const cgst = num(inv.cgst), sgst = num(inv.sgst), igst = num(inv.igst), cess = num(inv.cess)
      r.totalCgst += cgst; r.totalSgst += sgst; r.totalIgst += igst; r.totalCess += cess
      const tax = cgst + sgst + igst + cess
      if (String(inv.itcavl).toUpperCase() === "Y") r.itcAvailable += tax
      else r.itcUnavailable += tax
    }
  }
  // Round to paise to keep numeric(15,2) clean.
  for (const k of Object.keys(r) as (keyof Rollup)[]) {
    if (k !== "supplierCount" && k !== "totalDocs") r[k] = Math.round(r[k] * 100) / 100
  }
  return r
}

/** Persist one period's snapshot with chksum-based idempotency + is_current flip. */
async function persistSnapshot(
  supabase: ReturnType<typeof createServerClient>,
  userId: string,
  gstin: string,
  rtnprd: string,
  page: { chksum: string | null; gendt: string | null; docdata: unknown; raw: unknown; rtnprd: string },
  roll: Rollup,
): Promise<"ready" | "unchanged"> {
  const chksum = page.chksum ?? ""

  // Existing current snapshot for this period?
  const { data: current } = await supabase
    .from("gstr2b_snapshots")
    .select("id, chksum")
    .eq("user_id", userId).eq("gstin", gstin).eq("rtnprd", rtnprd)
    .eq("is_current", true)
    .maybeSingle()

  // Identical chksum → idempotent no-op (just refresh fetched_at).
  if (current && (current.chksum ?? "") === chksum) {
    await supabase.from("gstr2b_snapshots").update({ fetched_at: new Date().toISOString() }).eq("id", current.id)
    return "unchanged"
  }

  // New/changed chksum → demote the old current row, insert the new one.
  if (current) {
    await supabase.from("gstr2b_snapshots").update({ is_current: false }).eq("id", current.id)
  }

  const { error } = await supabase.from("gstr2b_snapshots").insert({
    user_id: userId,
    gstin,
    rtnprd,
    gendt: page.gendt,
    chksum: page.chksum,
    raw_payload: page.raw ?? {},
    supplier_count: roll.supplierCount,
    total_docs: roll.totalDocs,
    total_taxable: roll.totalTaxable,
    total_cgst: roll.totalCgst,
    total_sgst: roll.totalSgst,
    total_igst: roll.totalIgst,
    total_cess: roll.totalCess,
    itc_available: roll.itcAvailable,
    itc_unavailable: roll.itcUnavailable,
    status: "ready",
    is_current: true,
    fetched_at: new Date().toISOString(),
  })
  if (error) throw new Error(`gstr2b_snapshots insert failed (${rtnprd}): ${error.message}`)
  return "ready"
}

/** Resolve a user by GSTIN and sync (ops/diag backfill — diag is CRON_SECRET-gated). */
export async function sync2bByGstin(gstin: string, opts: { months?: number } = {}): Promise<SyncResult> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gst_credentials")
    .select("user_id")
    .eq("gstin", gstin.trim().toUpperCase())
    .maybeSingle()
  if (!data?.user_id) throw new GstError("auth_required", `no GST session for ${gstin}`)
  return sync2bForUser(data.user_id as string, opts)
}

/** Sync the last `months` (default 12) return periods of GSTR-2B for one user. */
export async function sync2bForUser(userId: string, opts: { months?: number } = {}): Promise<SyncResult> {
  const months = opts.months ?? 12
  const ctx = await loadContext(userId)
  if (!ctx) throw new GstError("auth_required", "No active GST session — connect or reconnect first.")

  const provider = getProvider()
  const supabase = createServerClient()
  const periods = lastNPeriods(months)
  const results: PeriodSyncResult[] = []
  let readyCount = 0
  let claimedCount = 0

  for (const rtnprd of periods) {
    try {
      const page = await provider.fetch2B(ctx, rtnprd, 1)
      const roll = summarize2b(page.docdata)
      const outcome = await persistSnapshot(supabase, userId, ctx.gstin, rtnprd, page, roll)
      if (outcome === "ready") readyCount++
      results.push({ rtnprd, status: outcome, docs: roll.totalDocs, itcAvailable: roll.itcAvailable })
    } catch (e) {
      if (e instanceof GstError) {
        results.push({ rtnprd, status: statusForGstError(e), kind: e.kind, error: e.message })
      } else {
        results.push({ rtnprd, status: "error", error: e instanceof Error ? e.message : String(e) })
      }
    }

    // Pair each period with its GSTR-3B Table-4 ITC ("Claimed"). Best-effort:
    // a 3B miss never affects the 2B sync outcome above.
    try {
      const filed = await persist3bSummary(supabase, provider, ctx, userId, rtnprd)
      if (filed) claimedCount++
    } catch { /* 3B unavailable for this period — leave Claimed null */ }
  }

  return { gstin: ctx.gstin, periods: results, readyCount, claimedCount }
}

/** Fetch + persist one period's GSTR-3B Table-4 ITC. Returns true when filed/stored. */
async function persist3bSummary(
  supabase: ReturnType<typeof createServerClient>,
  provider: ReturnType<typeof getProvider>,
  ctx: { gstin: string },
  userId: string,
  retperiod: string,
): Promise<boolean> {
  const summary = await provider.fetch3B(ctx as Parameters<typeof provider.fetch3B>[0], retperiod)
  const d = summary.data as Record<string, any> | null
  if (!d) return false

  const net = d.itc_elg?.itc_net ?? {}
  const ci = num(net.iamt), cc = num(net.camt), cs = num(net.samt), ce = num(net.csamt)
  const osup = d.sup_details?.osup_det ?? {}

  // Demote any existing current row for this period, then insert the fresh one.
  await supabase
    .from("gstr3b_summaries")
    .update({ is_current: false })
    .eq("user_id", userId).eq("gstin", ctx.gstin).eq("retperiod", retperiod).eq("is_current", true)

  const { error } = await supabase.from("gstr3b_summaries").insert({
    user_id: userId,
    gstin: ctx.gstin,
    retperiod,
    claimed_igst: r2(ci), claimed_cgst: r2(cc), claimed_sgst: r2(cs), claimed_cess: r2(ce),
    claimed_total: r2(ci + cc + cs + ce),
    outward_taxable: r2(num(osup.txval)),
    outward_tax: r2(num(osup.iamt) + num(osup.camt) + num(osup.samt) + num(osup.csamt)),
    filed: true,
    raw_payload: summary.raw ?? {},
    is_current: true,
    fetched_at: new Date().toISOString(),
  })
  if (error) throw new Error(`gstr3b_summaries insert failed (${retperiod}): ${error.message}`)
  return true
}
