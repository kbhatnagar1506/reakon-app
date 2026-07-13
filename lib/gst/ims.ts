// IMS (Invoice Management System) — sync the GSTN inbox + commit actions.
//
//   syncImsForUser   — pull all 8 IMS sections, normalize, upsert ims_invoices.
//   applyImsActions  — build the /ims/save payload, fire it, poll /ims/status,
//                      reflect the new status locally + write the audit log.
//   getImsInbox      — cheap dashboard read off the local store.
//
// IMS is the GSTN inbox where every B2B invoice/note a supplier files lands
// awaiting the recipient's Accept / Reject / keep-Pending BEFORE GSTR-2B drafts
// (~14th). No action = DEEMED ACCEPTED. We mirror it so the taxpayer never has
// to touch the portal.
//
// PRODUCTION-UNVERIFIED: response shapes (per-invoice status field, status-poll
// codes, ret_period semantics) are best-effort from the GSTN/WhiteBooks contract.
// Everything keeps `raw`, parses defensively, and logs each stage so the first
// real calls let us correct the extractors. Writes are LIVE — every action is
// logged (redacted) to ims_action_log before and after the portal round-trip.

import { cache } from "react"
import { createServerClient } from "@/lib/supabase/server"
import { getProvider } from "@/lib/gst"
import { GstError } from "@/lib/gst/errors"
import { loadContext } from "@/lib/gst/auth"
import { IMS_SECTIONS, type ImsSection, type ImsActionCode, type ImsSaveRecord, type ImsSaveState, type ImsStatusResult } from "@/lib/gst/types"
import { getPeriod2bInvoices } from "@/lib/gst/invoices"
import { inWindow, windowPeriods } from "@/lib/gst/window"
import { istPeriod } from "@/lib/ist"
import { normGstin } from "@/lib/gemini"

export type ImsPortalStatus = "no_action" | "accepted" | "rejected" | "pending"
export type ImsPushState = "none" | "pending" | "pushing" | "pushed" | "failed"

// ── Small defensive accessors (PostgREST returns numeric as string) ──
function field(raw: unknown, ...keys: string[]): unknown {
  if (!raw || typeof raw !== "object") return undefined
  const o = raw as Record<string, unknown>
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]
  return undefined
}
function asStr(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null
  if (typeof v === "number") return String(v)
  return null
}
function asNum(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}
function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

// ── Status mapping ───────────────────────────────────────────────────
function normalizeStatus(s: string | null): ImsPortalStatus {
  switch ((s ?? "").toUpperCase()) {
    case "A": case "ACCEPT": case "ACCEPTED": return "accepted"
    case "R": case "REJECT": case "REJECTED": return "rejected"
    case "P": case "PENDING": return "pending"
    default: return "no_action"
  }
}
/** Code GSTN expects as prev_status (the doc's current status before this change). */
function prevStatusCode(s: ImsPortalStatus): string {
  return s === "accepted" ? "A" : s === "rejected" ? "R" : s === "pending" ? "P" : "N"
}
function actionToStatus(a: ImsActionCode): ImsPortalStatus {
  return a === "A" ? "accepted" : a === "R" ? "rejected" : "pending"
}

/** The recipient's current open filing period (MMYYYY) — the ret_period header on /ims/save.
 *  IST-anchored (see ist.ts): the daily cron pushes near UTC midnight, where a UTC
 *  "current month" would be a month behind IST and stamp /ims/save with the wrong period.
 *  VERIFY against production: IMS actions count toward the period whose 2B is being drafted;
 *  we default to the current IST calendar month. Overridable by the caller. */
export function currentImsPeriod(now: Date = new Date()): string {
  return istPeriod(now, 0)
}

// ── DB row shape ─────────────────────────────────────────────────────
interface ImsRow {
  id: string
  user_id: string
  gstin: string
  section: ImsSection
  supplier_gstin: string | null
  supplier_name: string | null
  doc_number: string
  doc_date: string | null
  doc_type: string | null
  source_form: string | null
  source_rtnprd: string | null
  pos: string | null
  inv_value: string | number | null
  taxable: string | number | null
  igst: string | number | null
  cgst: string | number | null
  sgst: string | number | null
  cess: string | number | null
  portal_status: ImsPortalStatus
  ims_status_raw: string | null
  desired_action: ImsActionCode | null
  desired_action_at: string | null
  push_state: ImsPushState
  pushed_at: string | null
  push_error: string | null
  raw: unknown
  fetched_at: string | null
}

interface NormalizedIms {
  supplier_gstin: string | null
  supplier_name: string | null
  doc_number: string | null
  doc_date: string | null
  doc_type: string | null
  source_form: string | null
  source_rtnprd: string | null
  pos: string | null
  inv_value: number | null
  taxable: number | null
  igst: number | null
  cgst: number | null
  sgst: number | null
  cess: number | null
  ims_status_raw: string | null
  portal_status: ImsPortalStatus
}

/** Map one verbatim GSTN IMS doc record (any section) to our normalized columns. */
function normalizeRecord(section: ImsSection, raw: unknown): NormalizedIms {
  const isNote = section.includes("cn") || section.includes("dn")
  const ims_status_raw = asStr(field(raw, "ims_action", "imsStatus", "ims_status", "status", "flag", "action"))
  return {
    supplier_gstin: asStr(field(raw, "stin", "ctin", "supplier_gstin")),
    supplier_name: asStr(field(raw, "trdnm", "trade_name", "lgnm", "nm")),
    doc_number: asStr(field(raw, "inum", "nt_num", "num", "doc_num")),
    doc_date: asStr(field(raw, "idt", "nt_dt", "dt")),
    doc_type: asStr(field(raw, "inv_typ", "typ", "ntty", "note_type")) ?? (isNote ? (section.includes("cn") ? "C" : "D") : null),
    source_form: asStr(field(raw, "srcform", "src_form")),
    source_rtnprd: asStr(field(raw, "rtnprd", "ret_period", "supprd")),
    pos: asStr(field(raw, "pos")),
    inv_value: asNum(field(raw, "val")),
    taxable: asNum(field(raw, "txval")),
    igst: asNum(field(raw, "iamt", "igst")),
    cgst: asNum(field(raw, "camt", "cgst")),
    sgst: asNum(field(raw, "samt", "sgst")),
    cess: asNum(field(raw, "cess")),
    ims_status_raw,
    portal_status: normalizeStatus(ims_status_raw),
  }
}

/** Echo the stored doc back to /ims/save with action + prev_status overlaid.
 *  Round-tripping the GSTN doc verbatim is the intended save shape; we guarantee
 *  the documented identity/amount fields exist (filled from columns) when raw lacks them. */
function buildSaveRecord(row: ImsRow, action: ImsActionCode): ImsSaveRecord {
  const base = (row.raw && typeof row.raw === "object") ? { ...(row.raw as Record<string, unknown>) } : {}
  const ensure = (k: string, v: unknown) => { if ((base[k] === undefined || base[k] === null) && v !== null && v !== undefined) base[k] = v }
  const isNote = row.section.includes("cn") || row.section.includes("dn")
  ensure("stin", row.supplier_gstin)
  ensure("rtnprd", row.source_rtnprd)
  ensure("srcform", row.source_form ?? "R1")
  if (isNote) { ensure("nt_num", row.doc_number); ensure("nt_dt", row.doc_date) }
  else { ensure("inum", row.doc_number); ensure("idt", row.doc_date) }
  if (row.doc_type) ensure("inv_typ", row.doc_type)
  ensure("pos", row.pos)
  ensure("val", asNum(row.inv_value))
  ensure("txval", asNum(row.taxable))
  ensure("iamt", asNum(row.igst))
  ensure("camt", asNum(row.cgst))
  ensure("samt", asNum(row.sgst))
  ensure("cess", asNum(row.cess))
  base.action = action
  base.prev_status = prevStatusCode(row.portal_status)
  return { section: row.section, record: base }
}

// ── Sync ─────────────────────────────────────────────────────────────
export interface ImsSyncResult {
  gstin: string
  total: number
  persisted: number
  perSection: { section: ImsSection; count: number; error?: string }[]
}

/** Resolve a user by GSTIN and sync (ops/diag backfill). */
export async function syncImsByGstin(gstin: string): Promise<ImsSyncResult> {
  const supabase = createServerClient()
  const { data } = await supabase.from("gst_credentials").select("user_id").eq("gstin", gstin.trim().toUpperCase()).maybeSingle()
  if (!data?.user_id) throw new GstError("auth_required", `no GST session for ${gstin}`)
  return syncImsForUser(data.user_id as string)
}

/** Pull every IMS section's inbox and upsert it into ims_invoices. */
export async function syncImsForUser(userId: string): Promise<ImsSyncResult> {
  const ctx = await loadContext(userId)
  if (!ctx) throw new GstError("auth_required", "No active GST session — connect or reconnect first.")

  const provider = getProvider()
  const supabase = createServerClient()
  const tag = `[ims/sync] user=${userId} gstin=${ctx.gstin}`
  const t0 = Date.now()

  const perSection: ImsSyncResult["perSection"] = []
  let total = 0, persisted = 0

  for (const section of IMS_SECTIONS) {
    try {
      const list = await provider.fetchImsInvoices(ctx, section)
      const rows = list.rows
      total += rows.length
      let sectionPersisted = 0
      for (const raw of rows) {
        const norm = normalizeRecord(section, raw)
        if (!norm.doc_number) {
          console.warn(`${tag} ${section}: skipped a record with no doc number`)
          continue
        }
        await upsertImsInvoice(supabase, userId, ctx.gstin, section, norm, raw)
        sectionPersisted++
        persisted++
      }
      console.log(`${tag} ${section}: ${rows.length} fetched, ${sectionPersisted} persisted`)
      perSection.push({ section, count: rows.length })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error(`${tag} ${section}: FAILED — ${msg}`)
      perSection.push({ section, count: 0, error: msg })
    }
  }

  console.log(`${tag} done in ${Date.now() - t0}ms — ${persisted}/${total} persisted across ${perSection.length} sections`)
  return { gstin: ctx.gstin, total, persisted, perSection }
}

/** Upsert one inbox doc by natural identity. Portal is the source of truth for status. */
async function upsertImsInvoice(
  supabase: ReturnType<typeof createServerClient>,
  userId: string,
  gstin: string,
  section: ImsSection,
  norm: NormalizedIms,
  raw: unknown,
): Promise<void> {
  let q = supabase
    .from("ims_invoices")
    .select("id")
    .eq("user_id", userId).eq("gstin", gstin).eq("section", section).eq("doc_number", norm.doc_number!)
  q = norm.supplier_gstin ? q.eq("supplier_gstin", norm.supplier_gstin) : q.is("supplier_gstin", null)
  q = norm.source_rtnprd ? q.eq("source_rtnprd", norm.source_rtnprd) : q.is("source_rtnprd", null)
  const { data: existing } = await q.maybeSingle()

  const payload = {
    supplier_gstin: norm.supplier_gstin,
    supplier_name: norm.supplier_name,
    doc_date: norm.doc_date,
    doc_type: norm.doc_type,
    source_form: norm.source_form,
    pos: norm.pos,
    inv_value: norm.inv_value,
    taxable: norm.taxable,
    igst: norm.igst,
    cgst: norm.cgst,
    sgst: norm.sgst,
    cess: norm.cess,
    portal_status: norm.portal_status,
    ims_status_raw: norm.ims_status_raw,
    raw: (raw && typeof raw === "object") ? raw : {},
    fetched_at: new Date().toISOString(),
  }

  if (existing) {
    await supabase.from("ims_invoices").update(payload).eq("id", existing.id)
  } else {
    const { error } = await supabase.from("ims_invoices").insert({
      user_id: userId,
      gstin,
      section,
      doc_number: norm.doc_number,
      source_rtnprd: norm.source_rtnprd,
      ...payload,
    })
    // A unique-violation just means a concurrent sync inserted it — safe to ignore.
    if (error && error.code !== "23505") {
      throw new Error(`ims_invoices insert failed (${section}/${norm.doc_number}): ${error.message}`)
    }
  }
}

// ── Apply actions (LIVE write) ───────────────────────────────────────
export interface ApplyActionInput { invoiceId: string; action: ImsActionCode }
export interface ApplyActionResult { invoiceId: string; action: ImsActionCode; status: ImsPortalStatus | null; ok: boolean }
export interface ApplyResult {
  ok: boolean
  intTranId: string | null
  committed: number
  state: ImsSaveState | "timeout"
  results: ApplyActionResult[]
  error?: string
}

/** Poll /ims/status with backoff until done/error or attempts exhausted. */
async function pollUntilDone(
  provider: ReturnType<typeof getProvider>,
  ctx: NonNullable<Awaited<ReturnType<typeof loadContext>>>,
  intTranId: string,
): Promise<ImsStatusResult> {
  let last: ImsStatusResult = { state: "processing", code: null, raw: null }
  for (let i = 0; i < 6; i++) {
    await sleep(i === 0 ? 800 : 1500)
    try {
      last = await provider.pollImsStatus(ctx, intTranId)
      console.log(`[ims/apply] poll ${i + 1}/6 int_tran_id=${intTranId} state=${last.state} code=${last.code ?? "-"}`)
      if (last.state === "done" || last.state === "error") return last
    } catch (e) {
      console.warn(`[ims/apply] poll ${i + 1}/6 threw: ${e instanceof Error ? e.message : e}`)
      last = { state: "processing", code: null, raw: { error: String(e) } }
    }
  }
  return last
}

/**
 * Commit a batch of Accept/Reject/Pending to the portal. LIVE.
 *
 * On confirmed: ims_invoices.portal_status is updated to the new status and the
 * audit rows are marked confirmed. On error/timeout we DO NOT assume success —
 * the next sync reconciles true portal state (an async save may still land after
 * a poll timeout), and the audit rows are marked failed with the reason.
 */
export async function applyImsActions(
  userId: string,
  inputs: ApplyActionInput[],
  opts?: { retPeriod?: string },
): Promise<ApplyResult> {
  if (!inputs.length) return { ok: true, intTranId: null, committed: 0, state: "done", results: [] }

  const ctx = await loadContext(userId)
  if (!ctx) throw new GstError("auth_required", "No active GST session — connect or reconnect first.")

  const supabase = createServerClient()
  const provider = getProvider()
  const retPeriod = opts?.retPeriod ?? currentImsPeriod()

  const ids = [...new Set(inputs.map((i) => i.invoiceId))]
  const { data: rowData } = await supabase.from("ims_invoices").select("*").eq("user_id", userId).in("id", ids)
  const byId = new Map((rowData ?? []).map((r) => [(r as ImsRow).id, r as ImsRow]))

  const records: ImsSaveRecord[] = []
  const plan: { invoiceId: string; row: ImsRow; action: ImsActionCode }[] = []
  for (const inp of inputs) {
    const row = byId.get(inp.invoiceId)
    if (!row) { console.warn(`[ims/apply] unknown invoice id=${inp.invoiceId} user=${userId}`); continue }
    records.push(buildSaveRecord(row, inp.action))
    plan.push({ invoiceId: inp.invoiceId, row, action: inp.action })
  }
  if (!plan.length) throw new GstError("bad_request", "None of the selected invoices were found.")

  console.log(
    `[ims/apply] user=${userId} gstin=${ctx.gstin} retPeriod=${retPeriod} actions=${plan.length} ` +
    plan.map((p) => `${p.row.section}:${p.row.doc_number}=${p.action}`).join(","),
  )

  // Queue the audit rows BEFORE the portal call (raw_request carries no creds).
  const logRows = plan.map((p, idx) => ({
    user_id: userId,
    gstin: ctx.gstin,
    ret_period: retPeriod,
    invoice_id: p.invoiceId,
    section: p.row.section,
    doc_number: p.row.doc_number,
    supplier_gstin: p.row.supplier_gstin,
    action: p.action,
    prev_status: prevStatusCode(p.row.portal_status),
    result: "queued" as const,
    raw_request: records[idx].record as Record<string, unknown>,
  }))
  const { data: insertedLogs } = await supabase.from("ims_action_log").insert(logRows).select("id")
  const logIds = (insertedLogs ?? []).map((r) => r.id as string)

  // Fire /ims/save.
  let handle
  try {
    handle = await provider.saveImsActions(ctx, retPeriod, records)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error(`[ims/apply] /ims/save FAILED: ${msg}`)
    if (logIds.length) await supabase.from("ims_action_log").update({ result: "failed", error: msg }).in("id", logIds)
    throw e
  }
  console.log(`[ims/apply] /ims/save accepted int_tran_id=${handle.intTranId}`)
  if (logIds.length) await supabase.from("ims_action_log").update({ int_tran_id: handle.intTranId }).in("id", logIds)

  // Poll /ims/status.
  const status = await pollUntilDone(provider, ctx, handle.intTranId)

  if (status.state === "done") {
    const now = new Date().toISOString()
    for (const p of plan) {
      await supabase
        .from("ims_invoices")
        .update({ portal_status: actionToStatus(p.action), fetched_at: now })
        .eq("id", p.invoiceId).eq("user_id", userId)
    }
    if (logIds.length) {
      await supabase.from("ims_action_log")
        .update({ result: "confirmed", raw_response: (status.raw as Record<string, unknown>) ?? null })
        .in("id", logIds)
    }
    console.log(`[ims/apply] CONFIRMED ${plan.length} actions int_tran_id=${handle.intTranId}`)
    return {
      ok: true, intTranId: handle.intTranId, committed: plan.length, state: "done",
      results: plan.map((p) => ({ invoiceId: p.invoiceId, action: p.action, status: actionToStatus(p.action), ok: true })),
    }
  }

  const state: ApplyResult["state"] = status.state === "error" ? "error" : "timeout"
  const errMsg = status.state === "error"
    ? `IMS save reported an error (code=${status.code ?? "?"}).`
    : `IMS save wasn't confirmed in time. It may still complete — re-sync to confirm. (ref ${handle.intTranId})`
  if (logIds.length) {
    await supabase.from("ims_action_log")
      .update({ result: "failed", error: errMsg, raw_response: (status.raw as Record<string, unknown>) ?? null })
      .in("id", logIds)
  }
  console.error(`[ims/apply] ${state.toUpperCase()} int_tran_id=${handle.intTranId} — ${errMsg}`)
  return {
    ok: false, intTranId: handle.intTranId, committed: 0, state,
    results: plan.map((p) => ({ invoiceId: p.invoiceId, action: p.action, status: null, ok: false })),
    error: errMsg,
  }
}

// ── Stage (DB save on click) ─────────────────────────────────────────
export interface StageResult { staged: number; cleared: number }

/**
 * Save the user's Accept/Reject/Pending choice to the DB. Does NOT hit the portal —
 * the twice-daily gst-ims cron pushes pending rows. Choosing a doc's already-confirmed
 * status clears any queued change (a no-op revert).
 */
export async function stageImsActions(userId: string, inputs: ApplyActionInput[]): Promise<StageResult> {
  if (!inputs.length) return { staged: 0, cleared: 0 }
  const supabase = createServerClient()
  const ids = [...new Set(inputs.map((i) => i.invoiceId))]
  const { data } = await supabase.from("ims_invoices").select("id, portal_status").eq("user_id", userId).in("id", ids)
  const statusById = new Map((data ?? []).map((r) => [r.id as string, r.portal_status as ImsPortalStatus]))
  const now = new Date().toISOString()
  let staged = 0, cleared = 0

  for (const inp of inputs) {
    const portal = statusById.get(inp.invoiceId)
    if (portal === undefined) { console.warn(`[ims/stage] unknown invoice id=${inp.invoiceId} user=${userId}`); continue }
    if (actionToStatus(inp.action) === portal) {
      await supabase.from("ims_invoices")
        .update({ desired_action: null, desired_action_at: null, push_state: "none", push_error: null })
        .eq("id", inp.invoiceId).eq("user_id", userId)
      cleared++
    } else {
      await supabase.from("ims_invoices")
        .update({ desired_action: inp.action, desired_action_at: now, push_state: "pending", push_error: null })
        .eq("id", inp.invoiceId).eq("user_id", userId)
      staged++
    }
  }
  console.log(`[ims/stage] user=${userId} staged=${staged} cleared=${cleared}`)
  return { staged, cleared }
}

/**
 * Clear EVERY not-yet-pushed staged choice for a user (desired_action back to null).
 * Used when the user explicitly declines an agent-armed push — their "no" must
 * actually unstage, or the daily cron would push the declined actions anyway.
 * Only touches push_state='pending' rows (never an in-flight 'pushing' or done 'pushed').
 */
export async function clearStagedImsActions(userId: string): Promise<number> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("ims_invoices")
    .update({ desired_action: null, desired_action_at: null, push_state: "none", push_error: null })
    .eq("user_id", userId)
    .eq("push_state", "pending")
    .select("id")
  const n = data?.length ?? 0
  console.log(`[ims/stage] user=${userId} cleared ALL staged (${n} rows) on explicit decline`)
  return n
}

// ── Push pending (cron) ──────────────────────────────────────────────
export interface PushResult { pushed: number; failed: number; alreadyDone: number; state: "noop" | "done" | "error" | "timeout" }

/**
 * Push every queued (push_state='pending') choice to the portal. Skips rows the
 * portal already reflects, claims the rest ('pushing'), commits via applyImsActions,
 * then flips push_state. A timeout stays 'pending' to retry next run (re-pushing the
 * same action is idempotent on the portal).
 */
export async function pushPendingImsActions(userId: string): Promise<PushResult> {
  const supabase = createServerClient()

  // Recover rows stuck in 'pushing' — a crash/deploy between the claim and the
  // post-apply flip would otherwise strand them forever (the query below only
  // selects 'pending', so they'd never be retried, never failed, and count as
  // "queued" in the inbox for eternity). 15 min is far beyond a real push (~9s).
  const staleCutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString()
  const { data: recovered } = await supabase
    .from("ims_invoices")
    .update({ push_state: "pending" })
    .eq("user_id", userId)
    .eq("push_state", "pushing")
    .lt("updated_at", staleCutoff)
    .select("id")
  if (recovered?.length) console.warn(`[ims/push] user=${userId} recovered ${recovered.length} stale 'pushing' row(s) → pending`)

  const { data } = await supabase
    .from("ims_invoices")
    .select("id, desired_action, portal_status")
    .eq("user_id", userId)
    .eq("push_state", "pending")
    .not("desired_action", "is", null)
    .limit(500)
  const pendingRows = (data ?? []) as { id: string; desired_action: ImsActionCode; portal_status: ImsPortalStatus }[]
  if (!pendingRows.length) return { pushed: 0, failed: 0, alreadyDone: 0, state: "noop" }

  // Already-reflected on the portal → mark pushed, don't re-send.
  const reflected = pendingRows.filter((r) => actionToStatus(r.desired_action) === r.portal_status)
  if (reflected.length) {
    await supabase.from("ims_invoices")
      .update({ push_state: "pushed", pushed_at: new Date().toISOString(), push_error: null })
      .in("id", reflected.map((r) => r.id))
  }
  const candidatesToPush = pendingRows.filter((r) => actionToStatus(r.desired_action) !== r.portal_status)
  if (!candidatesToPush.length) return { pushed: 0, failed: 0, alreadyDone: reflected.length, state: "done" }

  // ATOMIC claim (compare-and-swap on push_state): two concurrent pushers (cron +
  // the WhatsApp/dashboard "push now") would otherwise both claim the same set and
  // double-fire /ims/save. Only rows we actually flipped are ours to push.
  const { data: claimed } = await supabase
    .from("ims_invoices")
    .update({ push_state: "pushing" })
    .eq("user_id", userId)
    .eq("push_state", "pending")
    .in("id", candidatesToPush.map((r) => r.id))
    .select("id")
  const claimedIds = new Set((claimed ?? []).map((r) => r.id as string))
  const toPush = candidatesToPush.filter((r) => claimedIds.has(r.id))
  if (!toPush.length) {
    console.log(`[ims/push] user=${userId} nothing claimed (concurrent pusher active)`)
    return { pushed: 0, failed: 0, alreadyDone: reflected.length, state: "done" }
  }
  const ids = toPush.map((r) => r.id)
  console.log(`[ims/push] user=${userId} pushing=${ids.length} alreadyReflected=${reflected.length}`)

  let result
  try {
    result = await applyImsActions(userId, toPush.map((r) => ({ invoiceId: r.id, action: r.desired_action })))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await supabase.from("ims_invoices").update({ push_state: "failed", push_error: msg }).in("id", ids).eq("push_state", "pushing")
    console.error(`[ims/push] user=${userId} applyImsActions threw: ${msg}`)
    return { pushed: 0, failed: ids.length, alreadyDone: reflected.length, state: "error" }
  }

  // All finalize flips are guarded on push_state='pushing': if the user re-staged
  // a DIFFERENT choice mid-push (stage sets push_state back to 'pending'), that
  // fresher choice must survive to the next push, not be stamped 'pushed'.
  if (result.state === "done") {
    await supabase.from("ims_invoices")
      .update({ push_state: "pushed", pushed_at: new Date().toISOString(), push_error: null })
      .in("id", ids).eq("push_state", "pushing")
    console.log(`[ims/push] user=${userId} CONFIRMED ${result.committed}`)
    return { pushed: result.committed, failed: 0, alreadyDone: reflected.length, state: "done" }
  }
  if (result.state === "error") {
    await supabase.from("ims_invoices").update({ push_state: "failed", push_error: result.error ?? "push failed" }).in("id", ids).eq("push_state", "pushing")
    return { pushed: 0, failed: ids.length, alreadyDone: reflected.length, state: "error" }
  }
  // timeout: leave pending to retry next cron run.
  await supabase.from("ims_invoices").update({ push_state: "pending" }).in("id", ids).eq("push_state", "pushing")
  console.warn(`[ims/push] user=${userId} TIMEOUT — left ${ids.length} pending for retry`)
  return { pushed: 0, failed: 0, alreadyDone: reflected.length, state: "timeout" }
}

// ── Dashboard read ───────────────────────────────────────────────────
export interface ImsInboxItem {
  id: string
  section: ImsSection
  supplierGstin: string | null
  supplierName: string | null
  docNumber: string
  docDate: string | null
  docType: string | null
  sourceForm: string | null
  sourceRtnprd: string | null
  pos: string | null
  invValue: number
  taxable: number
  igst: number
  cgst: number
  sgst: number
  cess: number
  tax: number
  portalStatus: ImsPortalStatus
  /** The user's queued choice not yet confirmed on the portal (null = none). */
  desiredAction: ImsActionCode | null
  /** Push lifecycle of the queued choice. */
  pushState: ImsPushState
  pushError: string | null
  /** Deemed-acceptance cut-off for THIS invoice's period (14th of the next month), ISO. */
  deadline?: string | null
  /** True when that cut-off is already past (deemed-accepted, or stuck if 2B paused). */
  pastCutoff?: boolean
  /** True when THIS supplier invoice is actually a member of its period's generated 2B
   *  (a real per-invoice membership test, not just "the period has a 2B") → it's been
   *  deemed-accepted into that 2B (settled/done), not "stuck waiting". */
  settledIn2b?: boolean
  fetchedAt: string | null
}

export interface ImsInbox {
  gstin: string | null
  items: ImsInboxItem[]
  counts: {
    total: number; accepted: number; rejected: number; pending: number; noAction: number; queued: number
    taxAtRisk: number
    /** Nearest upcoming deemed-acceptance cut-off across actionable invoices (ISO). */
    nextDeadline?: string | null
    /** No-action invoices past cut-off whose period has NO generated 2B yet — genuinely stuck. */
    pastCutoffCount?: number
    pastCutoffTax?: number
    /** No-action invoices whose period already HAS a 2B — deemed-accepted, settled (not waiting). */
    settledCount?: number
    settledTax?: number
  }
  syncedAt: string | null
}

/**
 * THE canonical "needs a decision" set, in the inbox's stable order. Every surface
 * that numbers invoices for the user (WhatsApp digest, agent get_ims_inbox,
 * stage_ims_decision) MUST derive from this one helper, or "A 2" can hit a
 * different invoice than the one the user was shown. This is the PRE-DEADLINE
 * actionable set — the invoices genuinely due before their 14th deemed-acceptance
 * cutoff. Excludes: settled (deemed-accepted into a generated 2B), already-queued
 * (desiredAction set), AND past-cutoff rows (their 14th has passed and their 2B is
 * paused behind a pending 3B — those are surfaced separately as the "stuck" bucket
 * via counts.pastCutoff*, not as an "act by the 14th" urgent item). Keeping past-
 * cutoff rows here made every downstream surface (deadline row, WhatsApp digest,
 * agent, CA console) overstate the urgent count/amount by the whole stuck backlog.
 */
export function actionableImsItems(items: ImsInboxItem[]): ImsInboxItem[] {
  return items.filter((it) => it.portalStatus === "no_action" && !it.settledIn2b && !it.pastCutoff && it.desiredAction == null)
}

/** Deemed-acceptance cut-off for an IMS period: 14th of the following month,
 *  23:59:59 IST (18:29:59 UTC) — same EOD-IST convention as every other deadline
 *  in this codebase (deadlines.ts, credit-history.ts). Was UTC-midnight (05:30 IST),
 *  flipping pastCutoff ~19h too early — a document could read "past cutoff, stuck"
 *  while the taxpayer still legally had the rest of the 14th to act on it. */
function imsDeadlineFor(period: string | null | undefined): Date | null {
  if (!period || !/^\d{6}$/.test(period)) return null
  const m = Number(period.slice(0, 2)), y = Number(period.slice(2))
  const nm = m === 12 ? 1 : m + 1
  const ny = m === 12 ? y + 1 : y
  return new Date(Date.UTC(ny, nm - 1, 14, 18, 29, 59))
}

// ── Per-invoice 2B membership ────────────────────────────────────────
// "Settled / deemed-accepted into a 2B" is a real membership test: does THIS
// supplier invoice actually appear in that period's generated 2B invoice list?
// Period-level 2B existence is NOT enough — a no-action invoice can sit in a
// period whose 2B exists yet not be one of its docs (e.g. the supplier filed it
// late, or it landed in a section the 2B hasn't pulled). The member key mirrors
// the reconcile engine's normalization exactly (normGstin from @/lib/gemini with
// raw-GSTIN fallback + a local normInum matching reconcile.ts's rule) so IMS and
// Reconcile agree on what "the same invoice" means.

/** Strip an invoice number to alphanumerics, uppercased — matches reconcile.ts. */
function normInum(s: string | null | undefined): string {
  return (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")
}
/** Membership key: normalized supplier GSTIN (raw fallback) + normalized inum.
 *  IDENTICAL to reconcile.ts / invoices.ts (normGstin from @/lib/gemini + normInum
 *  above) so a 2B cdnr note keyed by ntnum matches the same IMS note here. */
function memberKey(gstin: string | null | undefined, inum: string | null | undefined): string {
  return `${normGstin(gstin ?? null) ?? String(gstin ?? "")}|${normInum(inum)}`
}

/** A credit note (b2bcn/b2bcna section, or typ/doc_type 'C') REDUCES recipient ITC,
 *  so its tax counts NEGATIVE — same sign convention as the 2B cdnr path. Debit notes
 *  ('D') and invoices stay positive (they add ITC). */
function isCreditNote(r: Pick<ImsRow, "section" | "doc_type">): boolean {
  return r.section.includes("cn") || String(r.doc_type ?? "").toUpperCase() === "C"
}

function toItem(r: ImsRow, now: Date, member2b: Set<string>, nameByGstin: Map<string, string>): ImsInboxItem {
  const igst = Number(r.igst ?? 0), cgst = Number(r.cgst ?? 0), sgst = Number(r.sgst ?? 0), cess = Number(r.cess ?? 0)
  // Credit notes reduce ITC → signed negative so every rollup that sums it.tax
  // (taxAtRisk / pastCutoffTax / settledTax) nets a settled CN instead of inflating.
  const sign = isCreditNote(r) ? -1 : 1
  const deadline = imsDeadlineFor(r.source_rtnprd)
  // Settled = this exact supplier invoice is a member of ANY in-window generated 2B,
  // not just its own source period's — GSTN assigns 2B membership by FILING date, so
  // a late-filed invoice lands in a later month's 2B than its source period.
  const settledIn2b = member2b.has(memberKey(r.supplier_gstin, r.doc_number))
  return {
    id: r.id,
    section: r.section,
    supplierGstin: r.supplier_gstin,
    // The GSTN IMS API frequently omits the trade name (only the GSTIN is
    // reliable). Backfill from the name we DO hold for that GSTIN — from a
    // generated 2B (which carries trdnm) or a bill the user forwarded — so the
    // inbox shows "Sharma Steel", not "Unknown". Falls back to null only for a
    // brand-new supplier we've truly never seen named.
    supplierName: r.supplier_name || (r.supplier_gstin ? nameByGstin.get(normGstin(r.supplier_gstin) ?? "") ?? null : null),
    docNumber: r.doc_number,
    docDate: r.doc_date,
    docType: r.doc_type,
    sourceForm: r.source_form,
    sourceRtnprd: r.source_rtnprd,
    pos: r.pos,
    invValue: Number(r.inv_value ?? 0),
    taxable: Number(r.taxable ?? 0),
    igst, cgst, sgst, cess,
    tax: Math.round(sign * (igst + cgst + sgst + cess) * 100) / 100,
    portalStatus: r.portal_status,
    desiredAction: r.desired_action,
    pushState: r.push_state,
    pushError: r.push_error,
    deadline: deadline ? deadline.toISOString() : null,
    pastCutoff: deadline ? deadline.getTime() < now.getTime() : false,
    settledIn2b,
    fetchedAt: r.fetched_at,
  }
}

// cache(): the Overview composes this heavy read 3x (getOverviewVerdict +
// getEligibleClaimable + getUnclaimedItc). React cache dedupes to one per request.
export const getImsInbox = cache(async (userId: string): Promise<ImsInbox> => {
  const supabase = createServerClient()
  const now = new Date()

  const { data } = await supabase
    .from("ims_invoices").select("*").eq("user_id", userId)
    // `id` tiebreaker gives a deterministic total order — fetched_at collides
    // (a re-sync stamps every row in the same tight loop), and the WhatsApp agent
    // numbers awaiting invoices by position across two separate reads, so the
    // order must be stable or "accept 1,3" could hit the wrong invoices.
    .order("fetched_at", { ascending: false }).order("id", { ascending: true }).limit(2000)
  // Defensive read-window bound (the select itself isn't windowed). Mirror
  // reconcile's keep-null pattern: rows with no source period are kept (their
  // deadline/settlement is period-less anyway); non-null periods must be in window
  // OR the CURRENT period — IMS docs arrive as suppliers save GSTR-1/IFF *during*
  // the source month, and windowPeriods() ends at the previous completed month.
  // Without this escape hatch (same as getLive2a's), current-month invoices are
  // invisible in the inbox/counts/deadlines until the month completes, and the
  // eligible calc's IMS-rejected deduction can never fire.
  const curPeriod = currentImsPeriod(now)
  const rows = ((data ?? []) as ImsRow[]).filter(
    (r) => !r.source_rtnprd || inWindow(r.source_rtnprd, now) || r.source_rtnprd === curPeriod,
  )

  // Build ONE global per-invoice 2B membership set across EVERY in-window generated
  // 2B. We test true membership (this exact supplier invoice is one of some 2B's
  // docs) — that's what makes "settled / deemed-accepted" honest and consistent with
  // Reconcile. It must be the UNION over all in-window periods, not the invoice's own
  // period: GSTN assigns 2B membership by filing date, so a late-filed invoice lands
  // in a later month's 2B than its source. Keyed by supplier|inum (unique per
  // supplier), so which period it settled in is irrelevant. windowPeriods() excludes
  // the out-of-window seed 2B, so nothing is ever falsely marked accepted.
  const member2b = new Set<string>()
  // GSTIN → trade name, harvested from the SAME 2B invoices we load for member2b
  // (2B carries trdnm; IMS and 2A often don't). Zero extra 2B reads.
  const nameByGstin = new Map<string, string>()
  await Promise.all(
    windowPeriods(now).map(async (period) => {
      const invoices = await getPeriod2bInvoices(userId, period)
      for (const i of invoices) {
        member2b.add(memberKey(i.supplierGstin, i.invoiceNo))
        const g = normGstin(i.supplierGstin)
        if (g && i.supplierName && !nameByGstin.has(g)) nameByGstin.set(g, i.supplierName)
      }
    }),
  )
  // Second source: vendors the user has forwarded a bill from — we captured the
  // printed name. Fills GSTINs with no 2B history (e.g. current-month IMS docs).
  const { data: contacts } = await supabase
    .from("vendor_contacts").select("vendor_gstin, vendor_name").eq("user_id", userId).not("vendor_gstin", "is", null)
  for (const c of contacts ?? []) {
    const g = normGstin(c.vendor_gstin as string)
    if (g && c.vendor_name && !nameByGstin.has(g)) nameByGstin.set(g, c.vendor_name as string)
  }

  const items = rows.map((r) => toItem(r, now, member2b, nameByGstin))

  let accepted = 0, rejected = 0, pending = 0, noAction = 0, queued = 0, taxAtRisk = 0
  let pastCutoffCount = 0, pastCutoffTax = 0
  let settledCount = 0, settledTax = 0
  let nextDeadline: string | null = null
  for (const it of items) {
    if (it.pushState === "pending" || it.pushState === "pushing") queued++
    if (it.portalStatus === "accepted") accepted++
    else if (it.portalStatus === "rejected") rejected++
    else if (it.portalStatus === "pending") pending++
    else if (it.desiredAction === null) {
      // Portal no-action, no queued choice. Three cases:
      //  - settled : this invoice IS a member of its period's generated 2B → deemed-accepted into it, done (not waiting)
      //  - stuck   : past cut-off but NOT in any generated 2B yet → genuinely waiting (e.g. a 3B backlog)
      //  - upcoming: cut-off still ahead → act before its deadline
      if (it.settledIn2b) { settledCount++; settledTax += it.tax }
      else if (it.pastCutoff) { pastCutoffCount++; pastCutoffTax += it.tax }
      else {
        noAction++; taxAtRisk += it.tax
        if (it.deadline && (!nextDeadline || it.deadline < nextDeadline)) nextDeadline = it.deadline
      }
    }
  }
  const syncedAt = rows.reduce<string | null>((max, r) => (r.fetched_at && (!max || r.fetched_at > max) ? r.fetched_at : max), null)

  return {
    gstin: rows[0]?.gstin ?? null,
    items,
    counts: {
      total: items.length, accepted, rejected, pending, noAction, queued,
      taxAtRisk: Math.round(taxAtRisk * 100) / 100,
      nextDeadline,
      pastCutoffCount,
      pastCutoffTax: Math.round(pastCutoffTax * 100) / 100,
      settledCount,
      settledTax: Math.round(settledTax * 100) / 100,
    },
    syncedAt,
  }
})
