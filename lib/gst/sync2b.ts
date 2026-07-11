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
import { lastNPeriodsIst } from "@/lib/ist"
import { scheduleReconcile } from "@/lib/gst/reconcile"
import { periodLabel } from "@/lib/gst/overview"
import { enqueue } from "@/lib/notify/events"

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
  /** Periods for which a GSTR-1 outward summary was stored. */
  gstr1Count?: number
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
 * recent COMPLETED IST month (the current month's 2B is never generated yet).
 * IST-anchored so this WRITER agrees with the windowPeriods READER — see ist.ts.
 */
export function lastNPeriods(n: number, now: Date = new Date()): string[] {
  return lastNPeriodsIst(n, now)
}

/**
 * Roll up a 2B docdata payload into ITC-available totals.
 *
 * Net CDNR per the shared CDNR contract:
 *   itcAvailable = sum(b2b tax) - sum(cdnr C tax) + sum(cdnr D tax)
 * A credit note received (typ "C") reverses ITC the supplier had passed on; a debit
 * note received (typ "D") adds ITC. The b2b-scoped metrics (supplierCount/totalDocs/
 * totalTaxable/itcUnavailable and the per-head tax columns) stay b2b-only — only
 * itcAvailable nets the cdnr notes. Shape verified live (06AAJCV6335K1ZX, Dec'25):
 * cdnr[].nt[] entries carry `typ` (C/D) + flat cgst/sgst/igst/cess.
 */
export function summarize2b(docdata: unknown): Rollup {
  const r: Rollup = {
    supplierCount: 0, totalDocs: 0, totalTaxable: 0,
    totalCgst: 0, totalSgst: 0, totalIgst: 0, totalCess: 0,
    itcAvailable: 0, itcUnavailable: 0,
  }
  const dd = docdata as {
    b2b?: Array<{ inv?: unknown[] }>
    cdnr?: Array<{ nt?: unknown[] }>
  } | null | undefined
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
  // Net credit/debit notes by their OWN itcavl flag (C subtracts, D adds) — same
  // routing as lib/gst/invoices.ts flattenCdnr, so the snapshot rollup agrees with
  // the invoice-level credit page. A note flagged itcavl='N' nets against
  // itcUnavailable, NOT itcAvailable (routing purely by typ overstated the drop in
  // available credit by every N-flagged note).
  const cdnr = Array.isArray(dd?.cdnr) ? dd!.cdnr : []
  for (const supplier of cdnr) {
    const notes = Array.isArray(supplier?.nt) ? supplier.nt : []
    for (const raw of notes) {
      const nt = raw as Record<string, unknown>
      const tax = num(nt.cgst) + num(nt.sgst) + num(nt.igst) + num(nt.cess)
      const signed = String(nt.typ).toUpperCase() === "C" ? -tax : tax // C reduces ITC, D increases
      if (String(nt.itcavl).toUpperCase() === "Y") r.itcAvailable += signed
      else r.itcUnavailable += signed
    }
  }
  // Round to paise to keep numeric(15,2) clean.
  for (const k of Object.keys(r) as (keyof Rollup)[]) {
    if (k !== "supplierCount" && k !== "totalDocs") r[k] = Math.round(r[k] * 100) / 100
  }
  return r
}

interface Gstr1Rollup {
  filed: boolean
  taxable: number
  igst: number
  cgst: number
  sgst: number
  cess: number
  tax: number
  records: number
  grossTurnover: number
}

/** First present numeric value across candidate keys (GSP field-name drift). */
function pickNum(o: Record<string, unknown>, ...keys: string[]): number {
  for (const k of keys) {
    if (o[k] !== undefined && o[k] !== null) return num(o[k])
  }
  return 0
}

/**
 * Roll up the GSTR-1 return summary (`sec_sum[]`) into outward totals.
 *
 * Shape verified against live filed periods (06AAJCV6335K1ZX, Dec'25 + Jan'26):
 *   - GSTN emits a computed grand-total liability row, sec_nm "TTL_LIAB", that
 *     aggregates every outward section and matches GSTR-3B `osup_det` exactly.
 *     We use it alone — summing all rows triple-counts (B2B + B2B_4A + HSN +
 *     HSN_B2B + TTL_LIAB all repeat the same figures).
 *   - In this summary `ttl_tax` is the TAXABLE value (NOT the tax); the tax
 *     components are `ttl_igst/cgst/sgst/cess`; `ttl_val` is gross (incl. tax).
 *   - There is no `gt` in retsum, so gross turnover stays 0.
 *
 * Fallback (should never fire for a filed return): sum the 6 core outward PARENT
 * sections only — each already rolls up its own 4A/4B/6C/SEZ subsections, so this
 * avoids the HSN + per-table double-counting. Defensive: missing keys → 0.
 */
export function summarize1(data: unknown): Gstr1Rollup {
  const empty: Gstr1Rollup = {
    filed: false, taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, tax: 0, records: 0, grossTurnover: 0,
  }
  const d = data as Record<string, unknown> | null | undefined
  if (!d) return empty

  const secSum = Array.isArray(d.sec_sum) ? (d.sec_sum as Record<string, unknown>[]) : []
  const norm = (r: Record<string, unknown>) => String(r.sec_nm ?? r.secnm ?? "").toUpperCase()

  const liab = secSum.find((r) => norm(r) === "TTL_LIAB")
  const OUTWARD_PRIMARY = new Set(["B2B", "B2CL", "B2CS", "CDNR", "CDNUR", "EXP"])
  const src = liab ? [liab] : secSum.filter((r) => OUTWARD_PRIMARY.has(norm(r)))

  const roll: Gstr1Rollup = { ...empty, filed: true, grossTurnover: num(d.gt ?? d.cur_gt) }
  for (const r of src) {
    roll.taxable += pickNum(r, "ttl_tax", "ttl_txval", "txval")  // ttl_tax = taxable value
    roll.igst    += pickNum(r, "ttl_igst", "iamt")
    roll.cgst    += pickNum(r, "ttl_cgst", "camt")
    roll.sgst    += pickNum(r, "ttl_sgst", "samt")
    roll.cess    += pickNum(r, "ttl_cess", "csamt")
    roll.records += pickNum(r, "ttl_rec", "rec")
  }
  roll.tax = roll.igst + roll.cgst + roll.sgst + roll.cess
  roll.taxable = r2(roll.taxable)
  roll.igst = r2(roll.igst); roll.cgst = r2(roll.cgst)
  roll.sgst = r2(roll.sgst); roll.cess = r2(roll.cess)
  roll.tax = r2(roll.tax); roll.grossTurnover = r2(roll.grossTurnover)
  return roll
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
  // Atomic demote + upsert via the persist_2b_snapshot RPC. It does the chksum
  // idempotency check, the demote of the prior current row, and the insert of the
  // new one in ONE transaction — so the period can never be left currentless, and
  // it targets the coalesce(chksum,'') EXPRESSION index (which PostgREST on_conflict
  // could not), promoting a prior crashed run's stranded identity row back to
  // current instead of stranding the period. Returns 'ready' | 'unchanged'.
  const { data, error } = await supabase.rpc("persist_2b_snapshot", {
    p_user_id: userId,
    p_gstin: gstin,
    p_rtnprd: rtnprd,
    p_chksum: page.chksum,
    p_gendt: page.gendt,
    p_raw: page.raw ?? {},
    p_roll: roll,
  })
  if (error) throw new Error(`persist_2b_snapshot failed (${rtnprd}): ${error.message}`)
  return data as "ready" | "unchanged"
}

/** Record that a period legitimately has NO 2B (GSTN returned no_data) as a
 *  status='no_data' current row, so the gst-sync self-gate knows it's been CHECKED
 *  and won't re-fetch it every day. Reads filter status='ready', so this marker
 *  never leaks into dashboards; a real 2B (status='ready') always wins over it. */
async function persistNoData(
  supabase: ReturnType<typeof createServerClient>,
  userId: string, gstin: string, rtnprd: string,
): Promise<void> {
  // Real data beats a marker — if a ready snapshot is current, leave it untouched.
  const { data: current } = await supabase
    .from("gstr2b_snapshots").select("id, status")
    .eq("user_id", userId).eq("gstin", gstin).eq("rtnprd", rtnprd).eq("is_current", true)
    .maybeSingle()
  if (current && current.status === "ready") return

  const marker = {
    status: "no_data", is_current: true, fetched_at: new Date().toISOString(),
    supplier_count: 0, total_docs: 0, total_taxable: 0, total_cgst: 0, total_sgst: 0,
    total_igst: 0, total_cess: 0, itc_available: 0, itc_unavailable: 0, raw_payload: {},
  }
  // Reuse the chksum-null slot (matches the identity index) if present, else insert.
  const { data: slot } = await supabase
    .from("gstr2b_snapshots").select("id")
    .eq("user_id", userId).eq("gstin", gstin).eq("rtnprd", rtnprd).is("chksum", null)
    .maybeSingle()
  if (slot) {
    await supabase.from("gstr2b_snapshots").update(marker).eq("id", slot.id)
  } else {
    const { error } = await supabase.from("gstr2b_snapshots").insert({ user_id: userId, gstin, rtnprd, chksum: null, ...marker })
    if (error && error.code !== "23505") console.error(`[2b/sync] persistNoData (${rtnprd}): ${error.message}`)
  }
}

/** Merge multiple 2B docdata pages' b2b[]/cdnr[] arrays. Each file's supplier
 *  entries are simply concatenated (never merged by ctin) — GSTN can split a single
 *  supplier's invoice list across files, so two entries for the same ctin from two
 *  files are both kept and summarize2b sums across all of them; no info lost, no
 *  double count since inv[] arrays are never combined by key. */
function mergeDocdata(pages: unknown[]): { b2b: unknown[]; cdnr: unknown[] } {
  const b2b: unknown[] = []
  const cdnr: unknown[] = []
  for (const dd of pages) {
    const d = dd as { b2b?: unknown[]; cdnr?: unknown[] } | null | undefined
    if (Array.isArray(d?.b2b)) b2b.push(...d.b2b)
    if (Array.isArray(d?.cdnr)) cdnr.push(...d.cdnr)
  }
  return { b2b, cdnr }
}

/**
 * Fetch EVERY file of a period's GSTR-2B and merge them into one page. GSTN splits
 * large 2B JSONs across multiple files (`fileCount` > 1, roughly >1,000 docs) — we
 * used to only ever fetch file 1, so every doc beyond it silently vanished (claimable
 * understated, phantom "vendor didn't file" findings for perfectly-filed suppliers).
 * Sequential fetch (not Promise.all) to match the existing conservative one-period-
 * at-a-time pacing against the GSP in the caller below. `raw` becomes an array of
 * every file's raw response (was a single object) so nothing is lost for audit/replay;
 * chksum/gendt/rtnprd are taken from file 1 (consistent across files of one period).
 */
async function fetchAll2B(
  provider: ReturnType<typeof getProvider>,
  ctx: Parameters<typeof provider.fetch2B>[0],
  rtnprd: string,
): Promise<{ chksum: string | null; gendt: string | null; docdata: unknown; raw: unknown; rtnprd: string }> {
  const first = await provider.fetch2B(ctx, rtnprd, 1)
  if (!first.fileCount || first.fileCount <= 1) return first
  const pages: unknown[] = [first.docdata]
  const rawPages: unknown[] = [first.raw]
  for (let fileNum = 2; fileNum <= first.fileCount; fileNum++) {
    const page = await provider.fetch2B(ctx, rtnprd, fileNum)
    pages.push(page.docdata)
    rawPages.push(page.raw)
  }
  return { rtnprd: first.rtnprd, gendt: first.gendt, chksum: first.chksum, docdata: mergeDocdata(pages), raw: rawPages }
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
  let gstr1Count = 0

  for (const rtnprd of periods) {
    try {
      const page = await fetchAll2B(provider, ctx, rtnprd)
      const roll = summarize2b(page.docdata)
      const outcome = await persistSnapshot(supabase, userId, ctx.gstin, rtnprd, page, roll)
      if (outcome === "ready") {
        readyCount++
        // Notify: this period's 2B just landed/changed — "your May 2B is in:
        // ₹X claimable". Deduped per (period, chksum): a re-sync of the SAME 2B
        // can't re-notify; a genuinely regenerated 2B can. Urgent — the 2B
        // landing anchors the month's claim.
        void enqueue(userId, "twob_ready", {
          period: rtnprd,
          periodLabel: periodLabel(rtnprd),
          itcAvailable: roll.itcAvailable,
          docs: roll.totalDocs,
          suppliers: roll.supplierCount,
        }, {
          dedupeKey: `twob_ready:${userId}:${rtnprd}:${page.chksum ?? "nochksum"}`,
          priority: "urgent",
        })
      }
      results.push({ rtnprd, status: outcome, docs: roll.totalDocs, itcAvailable: roll.itcAvailable })
    } catch (e) {
      if (e instanceof GstError) {
        // A legitimately-empty 2B (no registered purchases) → record a no_data marker
        // so the gst-sync self-gate treats this period as checked and stops re-fetching
        // it daily. (generating/error are transient — leave them to retry.)
        if (e.kind === "no_data") {
          await persistNoData(supabase, userId, ctx.gstin, rtnprd).catch((err) =>
            console.error(`[2b/sync] persistNoData ${rtnprd}:`, err instanceof Error ? err.message : err))
        }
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

    // Pair each period with its GSTR-1 outward summary ("what you sold"), for the
    // GSTR-1-vs-3B reconciliation. Best-effort: a GSTR-1 miss never affects 2B/3B.
    try {
      const filed1 = await persist1Summary(supabase, provider, ctx, userId, rtnprd)
      if (filed1) gstr1Count++
    } catch { /* GSTR-1 unavailable for this period — leave outward null */ }
  }

  // A new/changed 2B snapshot changes the reconciliation candidate pool → re-match.
  // (3B / GSTR-1 changes don't affect recon — they're your own returns, not candidates.)
  // Debounced + mutex-safe; no-op chksum syncs don't trigger it.
  if (readyCount > 0) scheduleReconcile(userId, "2B update")

  return { gstin: ctx.gstin, periods: results, readyCount, claimedCount, gstr1Count }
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

  const derived = {
    claimed_igst: r2(ci), claimed_cgst: r2(cc), claimed_sgst: r2(cs), claimed_cess: r2(ce),
    claimed_total: r2(ci + cc + cs + ce),
    outward_taxable: r2(num(osup.txval)),
    outward_tax: r2(num(osup.iamt) + num(osup.camt) + num(osup.samt) + num(osup.csamt)),
    filed: true,
  }

  // Skip the heavy demote+insert when nothing semantic changed. Compare the DERIVED
  // columns only — raw_payload carries volatile HTTP headers, so hashing the whole
  // payload would defeat itself and write a duplicate every sync. (3B has no chksum
  // guard like 2B; without this it churned ~81 duplicate heavy rows.)
  const { data: cur } = await supabase
    .from("gstr3b_summaries")
    .select("id, claimed_igst, claimed_cgst, claimed_sgst, claimed_cess, claimed_total, outward_taxable, outward_tax, filed")
    .eq("user_id", userId).eq("gstin", ctx.gstin).eq("retperiod", retperiod).eq("is_current", true)
    .maybeSingle()
  if (cur && (Object.keys(derived) as (keyof typeof derived)[]).every((k) => num(cur[k]) === num(derived[k]) || cur[k] === derived[k])) {
    await supabase.from("gstr3b_summaries").update({ fetched_at: new Date().toISOString() }).eq("id", cur.id)
    return true
  }

  // Atomic demote + insert (history-preserving) in one txn via RPC.
  const { error } = await supabase.rpc("persist_3b_summary", {
    p_user_id: userId,
    p_gstin: ctx.gstin,
    p_retperiod: retperiod,
    p_derived: derived,
    p_raw: summary.raw ?? {},
  })
  if (error) throw new Error(`persist_3b_summary failed (${retperiod}): ${error.message}`)
  return true
}

/** Fetch + persist one period's GSTR-1 outward summary. Returns true when filed/stored. */
async function persist1Summary(
  supabase: ReturnType<typeof createServerClient>,
  provider: ReturnType<typeof getProvider>,
  ctx: { gstin: string },
  userId: string,
  retperiod: string,
): Promise<boolean> {
  const summary = await provider.fetch1Summary(ctx as Parameters<typeof provider.fetch1Summary>[0], retperiod)
  const roll = summarize1(summary.data)
  if (!roll.filed) return false

  const derived = {
    outward_taxable: roll.taxable,
    outward_igst: roll.igst,
    outward_cgst: roll.cgst,
    outward_sgst: roll.sgst,
    outward_cess: roll.cess,
    outward_tax: roll.tax,
    total_records: roll.records,
    gross_turnover: roll.grossTurnover,
    filed: true,
  }

  // Skip the heavy demote+insert (AND the extra /gstr1/b2b call below) when nothing
  // semantic changed. Compare the DERIVED columns only — raw_payload carries volatile
  // HTTP headers, so whole-payload hashing would defeat itself. GSTR-1 has no chksum
  // guard like 2B; without this it churned ~63 duplicate heavy rows.
  const { data: cur } = await supabase
    .from("gstr1_summaries")
    .select("id, outward_taxable, outward_igst, outward_cgst, outward_sgst, outward_cess, outward_tax, total_records, gross_turnover, filed")
    .eq("user_id", userId).eq("gstin", ctx.gstin).eq("retperiod", retperiod).eq("is_current", true)
    .maybeSingle()
  if (cur && (Object.keys(derived) as (keyof typeof derived)[]).every((k) => num(cur[k]) === num(derived[k]) || cur[k] === derived[k])) {
    await supabase.from("gstr1_summaries").update({ fetched_at: new Date().toISOString() }).eq("id", cur.id)
    return true
  }

  // Pull invoice-level B2B sales for the drill-down — but only when the summary
  // shows entries (a nil/unfiled period costs no extra call). Best-effort: a b2b
  // miss still stores the summary. We keep the raw /gstr1/b2b response; the read
  // layer (lib/gst/returns.ts) navigates data.b2b defensively.
  let b2bPayload: unknown = null
  if (roll.records > 0) {
    try {
      const b2b = await provider.fetch1(ctx as Parameters<typeof provider.fetch1>[0], "b2b", retperiod)
      b2bPayload = b2b.raw ?? null
    } catch { /* keep summary; invoice detail unavailable this run */ }
  }

  // Atomic demote + insert (history-preserving, carries b2b_payload) in one txn via RPC.
  const { error } = await supabase.rpc("persist_1_summary", {
    p_user_id: userId,
    p_gstin: ctx.gstin,
    p_retperiod: retperiod,
    p_derived: derived,
    p_raw: summary.raw ?? {},
    p_b2b: b2bPayload,
  })
  if (error) throw new Error(`persist_1_summary failed (${retperiod}): ${error.message}`)
  return true
}
