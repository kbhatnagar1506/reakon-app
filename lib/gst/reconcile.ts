// Bill ↔ GSTR-2B/2A reconciliation engine.
//
// Goal is AUTOMATION, not a review queue. Each inward purchase bill runs a cascade:
//   exact → fuzzy → AI (Gemini) → needs_review
// and most resolve automatically. The ONLY thing that reaches a human is a genuine
// AI "unsure". A confident "no candidate from this vendor" is auto-concluded as
// missing_in_2b (vendor hasn't filed = at-risk money) — never dumped to review.
//
// confidence is INTERNAL (logged/stored for audit), never surfaced as a score — the
// UI conveys confidence through side-by-side visibility.

import { createServerClient } from "@/lib/supabase/server"
import { getCreditData, type CreditInvoice, type ImsStatus } from "@/lib/gst/invoices"
import { matchInvoiceAI, normGstin, type AiMatchCandidate } from "@/lib/gemini"
import { windowPeriods } from "@/lib/gst/window"
import { is164Expired } from "@/lib/gst/fy"
import { enqueue } from "@/lib/notify/events"

// ── normalization ─────────────────────────────────────────────────────
function normInum(s: string | null | undefined): string {
  return (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")
}
function digitTail(s: string | null | undefined, n = 6): string {
  const d = (s ?? "").replace(/\D/g, "")
  return d.length >= 3 ? d.slice(-n) : ""
}
/** Parse ISO (YYYY-MM-DD) or DD-MM-YYYY / DD/MM/YYYY → YYYYMMDD number. */
function dateKey(s: string | null | undefined): number {
  if (!s) return 0
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return Number(m[1] + m[2] + m[3])
  m = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec(s)
  if (m) return Number(m[3] + m[2] + m[1])
  return 0
}
function keyToDate(k: number): Date | null {
  if (!k || k < 19000101) return null
  const y = Math.floor(k / 10000), mo = Math.floor((k % 10000) / 100), d = k % 100
  return new Date(Date.UTC(y, mo - 1, d))
}
function daysApart(ka: number, kb: number): number {
  const a = keyToDate(ka), b = keyToDate(kb)
  if (!a || !b) return 99999
  return Math.abs((a.getTime() - b.getTime()) / 86_400_000)
}
function valueClose(a: number, b: number): boolean {
  const d = Math.abs(a - b)
  return d <= Math.max(1, 0.01 * Math.max(Math.abs(a), Math.abs(b)))
}

// ── Match reasoning — a ONE-LINE verdict per finding. The data points (invoice /
//    date / value) render as chips in the UI, so the prose stays terse. ─────────
const inr0 = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`

function matchReason(_bill: Bill, c: Candidate, tier: Finding["tier"], state: ReconState): string {
  const src = c.source === "2b" ? "GSTR-2B" : "GSTR-2A"
  if (state === "ims_rejected") return `In your ${src}, but you rejected it in IMS — not claimable.`
  if (state === "value_mismatch") return `Same invoice in your ${src}, value differs — worth a check.`
  if (tier === "exact") return `Exact match in your ${src}.`
  if (tier === "ai") return `Matched in your ${src}.`
  return `Close match in your ${src}.`
}

/** One-line verdict for a NO-match (at-risk) finding. */
function noMatchReason(_bill: Bill, _consideredCount: number): string {
  return `Not in your 2B/2A yet — the vendor likely hasn't filed it.`
}
function r2(n: number): number { return Math.round(n * 100) / 100 }

// ── candidate + bill shapes ───────────────────────────────────────────
interface Candidate {
  id: string                 // "<src>:<period>|<ctin>|<inum>"
  source: "2b" | "2a"
  period: string
  supplierGstin: string
  supplierName: string | null
  invoiceNo: string
  invoiceDate: string        // DD-MM-YYYY
  taxable: number
  tax: number
  imsStatus?: ImsStatus
  // precomputed
  _ninum: string
  _tail: string
  _dkey: number
  _matched?: boolean
  // True for a 2B cdnr credit/debit NOTE (keyed by ntnum). A note has no
  // independent purchase bill — it nets ITC against the b2b invoice it relates
  // to — so it stays a live MATCH candidate but is excluded from the reverse
  // "unbooked" pass (it must never surface as a phantom unbooked finding, which
  // for a credit note would also carry a confusing negative tax).
  _note?: boolean
}
interface Bill {
  id: string
  vendorGstin: string | null
  vendorName: string | null
  invoiceNumber: string | null
  invoiceDate: string | null   // ISO
  taxable: number
  tax: number
  total: number | null
  itcScenario: string | null
  _ninum: string
  _tail: string
  _dkey: number
}

type ReconState =
  | "matched_exact" | "matched_fuzzy" | "matched_ai" | "value_mismatch"
  | "missing_in_2b" | "unbooked" | "duplicate" | "ims_rejected" | "needs_review"

interface Finding {
  bill_id: string | null
  state: ReconState
  tier: "exact" | "fuzzy" | "ai" | "none"
  match: Candidate | null
  tax_amount: number
  reasoning: string   // plain-English "why", with the data points — persisted for audit
  ai?: { verdict: string; confidence: string; reasoning: string; model: string }
}

// ── candidate pool ────────────────────────────────────────────────────
/**
 * 2B candidate pool. `getCreditData().invoices` already NETS the docdata.cdnr
 * credit/debit notes (signed: negative tax for typ='C') in alongside docdata.b2b
 * — keyed by ntnum under vendor=ctin with the SAME normalization the b2b path
 * uses — so credit notes enter reconciliation here automatically. `noteKeys`
 * (period|normGstin|normInum(ntnum), derived from the raw cdnr sections) marks
 * which of those rows are notes so the reverse "unbooked" pass can skip them: a
 * note nets against its related invoice and has no standalone purchase bill.
 */
function from2b(invoices: CreditInvoice[], noteKeys: Set<string>): Candidate[] {
  return invoices.map((i) => {
    const ctin = normGstin(i.supplierGstin) ?? i.supplierGstin
    const ninum = normInum(i.invoiceNo)
    return {
      id: `2b:${i.id}`,
      source: "2b" as const,
      period: i.period,
      supplierGstin: ctin,
      supplierName: i.supplierName,
      invoiceNo: i.invoiceNo,
      invoiceDate: i.invoiceDate,
      taxable: i.taxable,
      tax: i.totalTax,
      imsStatus: i.imsStatus,
      _ninum: ninum,
      _tail: digitTail(i.invoiceNo),
      _dkey: i.dateKey || dateKey(i.invoiceDate),
      _note: noteKeys.has(`${i.period}|${ctin}|${ninum}`),
    }
  })
}

/** Pull the ntnum membership keys (period|normGstin|normInum) for the 2B cdnr
 *  notes in the given snapshots, so from2b can tag note candidates. Mirrors the
 *  shared CDNR contract: notes live in raw_payload.…docdata.cdnr[].nt[], keyed by
 *  ntnum under supplier ctin — IDENTICAL normalization to the b2b/reconcile path. */
function cdnrNoteKeys(snapshots: Array<{ rtnprd: string; raw_payload: unknown }>): Set<string> {
  const keys = new Set<string>()
  for (const snap of snapshots) {
    const rp = (snap.raw_payload && typeof snap.raw_payload === "object") ? snap.raw_payload as Record<string, any> : null
    const docdata = rp?.data?.data?.docdata ?? rp?.data?.docdata ?? rp?.docdata ?? null
    const cdnr = docdata?.cdnr
    if (!Array.isArray(cdnr)) continue
    for (const sup of cdnr) {
      const ctin = normGstin(String(sup?.ctin ?? "")) ?? String(sup?.ctin ?? "")
      const notes = Array.isArray(sup?.nt) ? sup.nt : []
      for (const n of notes) {
        keys.add(`${snap.rtnprd}|${ctin}|${normInum(String(n?.ntnum ?? ""))}`)
      }
    }
  }
  return keys
}

/** Sum a 2A itms[].itm_det (or flat) line-item block → taxable + tax. */
function sum2aItems(itms: unknown): { txval: number; tax: number } {
  let txval = 0, tax = 0
  const arr = Array.isArray(itms) ? itms : []
  for (const it of arr) {
    const d = (it as any)?.itm_det ?? it ?? {}
    txval += Number(d.txval ?? 0)
    tax += Number(d.iamt ?? 0) + Number(d.camt ?? 0) + Number(d.samt ?? 0) + Number(d.csamt ?? 0)
  }
  return { txval, tax }
}

/** Parse per-invoice 2A candidates from a gstr2a_snapshots raw payload: b2b
 *  invoices + cdn credit/debit notes. cdn notes are keyed by note number (ntnum),
 *  carry SIGNED values (typ 'C' credit = negative), and are flagged `_note` so the
 *  reverse "unbooked" pass skips them — mirroring the 2B cdnr treatment. The cdn
 *  array lives under `_cdn` (written by sync2a); data.cdn / cdn are read as
 *  fallbacks for robustness. */
function from2a(raw: unknown, period: string): Candidate[] {
  const root = (raw && typeof raw === "object") ? raw as Record<string, any> : null
  const out: Candidate[] = []

  const b2b = root?.data?.b2b ?? root?.b2b
  if (Array.isArray(b2b)) {
    for (const sup of b2b) {
      const ctin = normGstin(String(sup?.ctin ?? "")) ?? String(sup?.ctin ?? "")
      const invs = Array.isArray(sup?.inv) ? sup.inv : []
      for (const inv of invs) {
        const { txval, tax } = sum2aItems(inv?.itms)
        const inum = String(inv?.inum ?? "")
        const idt = String(inv?.idt ?? "")
        out.push({
          id: `2a:${period}|${ctin}|${inum}`,
          source: "2a", period,
          supplierGstin: ctin, supplierName: null,
          invoiceNo: inum, invoiceDate: idt,
          taxable: r2(txval), tax: r2(tax),
          _ninum: normInum(inum), _tail: digitTail(inum), _dkey: dateKey(idt),
        })
      }
    }
  }

  const cdn = root?._cdn ?? root?.data?.cdn ?? root?.cdn
  if (Array.isArray(cdn)) {
    for (const sup of cdn) {
      const ctin = normGstin(String(sup?.ctin ?? "")) ?? String(sup?.ctin ?? "")
      const notes = Array.isArray(sup?.nt) ? sup.nt : []
      for (const nt of notes) {
        const sign = String(nt?.typ ?? nt?.ntty ?? "").toUpperCase() === "C" ? -1 : 1
        const base = sum2aItems(nt?.itms)
        const ntnum = String(nt?.nt_num ?? nt?.ntnum ?? "")
        const ntdt = String(nt?.nt_dt ?? nt?.dt ?? "")
        out.push({
          id: `2a:cdn:${period}|${ctin}|${ntnum}`,
          source: "2a", period,
          supplierGstin: ctin, supplierName: null,
          invoiceNo: ntnum, invoiceDate: ntdt,
          taxable: r2(sign * base.txval), tax: r2(sign * base.tax),
          _ninum: normInum(ntnum), _tail: digitTail(ntnum), _dkey: dateKey(ntdt),
          _note: true,
        })
      }
    }
  }
  return out
}

// ── the cascade for ONE bill ──────────────────────────────────────────
const AI_CALL_CAP = 120

async function reconcileBill(
  bill: Bill,
  candidates: Candidate[],
  ctx: { aiCalls: number },
): Promise<Finding> {
  if (bill.itcScenario === "duplicate") {
    return { bill_id: bill.id, state: "duplicate", tier: "none", match: null, tax_amount: bill.tax, reasoning: "Already on file — not double-counted." }
  }

  const vg = normGstin(bill.vendorGstin)
  const sameVendor = vg ? candidates.filter((c) => !c._matched && c.supplierGstin === vg) : []

  // Tier 1 — EXACT: inum + date + taxable all line up.
  const exact = sameVendor.find((c) =>
    c._ninum && c._ninum === bill._ninum && c._dkey === bill._dkey && valueClose(c.taxable, bill.taxable))
  if (exact) return settle(exact, "matched_exact", "exact", bill)

  // Tier 2 — FUZZY: invoice# normalized/tail match, or value+date within tolerance.
  let best: { c: Candidate; score: number } | null = null
  for (const c of sameVendor) {
    const inumHit = c._ninum && c._ninum === bill._ninum ? 1
      : c._tail && bill._tail && c._tail === bill._tail ? 0.8
      : c._ninum && bill._ninum && (c._ninum.includes(bill._ninum) || bill._ninum.includes(c._ninum)) ? 0.6 : 0
    const valHit = valueClose(c.taxable, bill.taxable) ? 1 : 0
    const dateHit = c._dkey && bill._dkey && daysApart(c._dkey, bill._dkey) <= 5 ? 1 : 0
    const score = inumHit * 2 + valHit + dateHit * 0.5
    if (score > 0 && (!best || score > best.score)) best = { c, score }
  }
  if (best) {
    const { c, score } = best
    const valOk = valueClose(c.taxable, bill.taxable)
    const dateOk = !!(c._dkey && bill._dkey && daysApart(c._dkey, bill._dkey) <= 5)
    const inumExact = !!(c._ninum && c._ninum === bill._ninum)
    // Strong fuzzy: a real inum hit, or value+date both agree.
    if (score >= 2 || (valOk && dateOk)) {
      if (valOk) return settle(c, "matched_fuzzy", "fuzzy", bill)
      // Value is off beyond rounding. Only call it the SAME invoice (value_mismatch)
      // when the invoice number matches EXACTLY. A tail-only / substring inum hit with
      // a wrong value is probably a DIFFERENT invoice (vendors reuse digit tails across
      // a series), so settling it here would consume the candidate and force this
      // invoice's true counterpart to missing_in_2b. Let AI adjudicate instead.
      if (inumExact) return settle(c, "value_mismatch", "fuzzy", bill)
      // else: fall through to Tier 3 (AI) without consuming `c`.
    }
  }

  // Tier 3 — AI. Build a candidate net: same-vendor first, then value-near across
  // all vendors (covers a mis-extracted GSTIN). If there's NOTHING plausible, skip
  // the AI call and auto-conclude the vendor hasn't filed.
  const valueNear = candidates.filter((c) => !c._matched && c.supplierGstin !== vg && valueClose(c.taxable, bill.taxable) && daysApart(c._dkey, bill._dkey) <= 31)
  const net = [...sameVendor, ...valueNear].slice(0, 12)

  if (net.length === 0) {
    // Vendor filed nothing matching → confident at-risk. AUTOMATED, not review.
    return { bill_id: bill.id, state: "missing_in_2b", tier: "none", match: null, tax_amount: bill.tax, reasoning: noMatchReason(bill, 0) }
  }
  if (ctx.aiCalls >= AI_CALL_CAP) {
    return { bill_id: bill.id, state: "needs_review", tier: "none", match: null, tax_amount: bill.tax, reasoning: `${net.length} possible match${net.length === 1 ? "" : "es"} — queued for review.` }
  }

  ctx.aiCalls++
  const aiCands: AiMatchCandidate[] = net.map((c) => ({
    id: c.id, supplierGstin: c.supplierGstin, supplierName: c.supplierName,
    invoiceNumber: c.invoiceNo, invoiceDate: c.invoiceDate, taxable: c.taxable, tax: c.tax,
  }))
  let ai
  try {
    ai = await matchInvoiceAI({
      vendorGstin: bill.vendorGstin, vendorName: bill.vendorName,
      invoiceNumber: bill.invoiceNumber, invoiceDate: bill.invoiceDate,
      taxable: bill.taxable, tax: bill.tax, total: bill.total,
    }, aiCands)
  } catch (e) {
    console.error(`[reconcile] AI match failed for bill ${bill.id}:`, e instanceof Error ? e.message : e)
    return { bill_id: bill.id, state: "needs_review", tier: "none", match: null, tax_amount: bill.tax, reasoning: "Couldn't auto-match — queued for review." }
  }

  const aiMeta = { verdict: ai.verdict, confidence: ai.confidence, reasoning: ai.reasoning, model: ai.model }
  if (ai.verdict === "matched" && ai.matchedCandidateId) {
    const c = net.find((x) => x.id === ai.matchedCandidateId)
    if (c) return settle(c, "matched_ai", "ai", bill) // terse verdict; chips carry the detail
  }
  if (ai.verdict === "no_match") {
    // Confident the vendor didn't file THIS invoice → at-risk. AUTOMATED.
    return { bill_id: bill.id, state: "missing_in_2b", tier: "ai", match: null, tax_amount: bill.tax, ai: aiMeta, reasoning: noMatchReason(bill, net.length) }
  }
  // unsure (or matched-without-valid-id, already downgraded) → the one review path.
  // Keep the AI's short read here — this is the one place a human genuinely needs it.
  return { bill_id: bill.id, state: "needs_review", tier: "ai", match: null, tax_amount: bill.tax, ai: aiMeta, reasoning: ai.reasoning || "Possible match — worth a look." }
}

function settle(c: Candidate, state: ReconState, tier: Finding["tier"], bill: Bill): Finding {
  c._matched = true
  // A matched invoice that was rejected/pending in IMS isn't actually claimable.
  const finalState: ReconState = c.imsStatus === "rejected" ? "ims_rejected" : state
  return { bill_id: bill.id, state: finalState, tier, match: c, tax_amount: bill.tax || c.tax, reasoning: matchReason(bill, c, tier, finalState) }
}

// ── orchestration ─────────────────────────────────────────────────────
export interface ReconcileResult {
  gstin: string
  bills: number
  findings: number
  byState: Record<string, number>
  aiCalls: number
  unbooked: number
  /** True when a GATED call was skipped because the prior result is still fresh. */
  skipped?: boolean
}

// One reconcile per user at a time — concurrent callers JOIN the in-flight run
// (the daily cron and the WhatsApp agent's refresh:true both hit this path).
//
// MULTI-DYNO CAVEAT (this map is per-process): if a second dyno ever runs a
// reconcile concurrently for the same user, this mutex does NOT stop it. That is
// survivable by design: reconcile_record_run does supersede+insert in ONE
// transaction, so two overlapping runs serialize on the row locks — the worst
// case is two adjacent runs (the earlier instantly superseded), never duplicated
// is_current rows and never a currentless state. The mutex exists to avoid the
// WASTE (up to 120 AI calls per run), not for correctness; a multi-dyno future
// should add a pg_advisory_xact_lock(user_id) inside the RPC to get both.
const inflightReconciles = new Map<string, Promise<ReconcileResult>>()

// Reactive-reconcile debounce: a burst of new-data events (bills forwarded, a 2A/2B
// sync bringing changes) coalesces into ONE run ~45s after the LAST event, instead
// of one run per event. Fire-and-forget; the mutex above prevents overlap and the
// daily gst-reconcile cron is the backstop. In-process (single web dyno); a lost
// timer (dyno restart) is caught by the next event or the daily cron.
const reconcileTimers = new Map<string, ReturnType<typeof setTimeout>>()
const RECONCILE_DEBOUNCE_MS = 45_000

export function scheduleReconcile(userId: string, reason: string): void {
  const existing = reconcileTimers.get(userId)
  if (existing) clearTimeout(existing)
  const t = setTimeout(() => {
    reconcileTimers.delete(userId)
    console.log(`[reconcile] reactive run user=${userId} (${reason})`)
    reconcileForUser(userId, { trigger: reason }).catch((e) =>
      console.error(`[reconcile] reactive run failed user=${userId}:`, e instanceof Error ? e.message : e))
  }, RECONCILE_DEBOUNCE_MS)
  if (typeof t.unref === "function") t.unref() // don't hold the process open for this
  reconcileTimers.set(userId, t)
}

// The daily gst-reconcile cron runs at a fixed hour, but the reactive path already
// re-matches on every bill / 2A / 2B change — so a same-day cron run is usually
// redundant work (up to 120 AI calls per user). A GATED call skips when the prior
// result is still fresh: a recent run AND no new bill / 2B since. 2A changes are
// covered by the reactive trigger (which forces, not gated); the time floor is the
// backstop if the reactive path went silent (e.g. a lost debounce timer).
const RECONCILE_FRESH_FLOOR_MS = 23 * 60 * 60 * 1000

async function isReconcileFresh(supabase: ReturnType<typeof createServerClient>, userId: string): Promise<boolean> {
  // The runs ledger is authoritative for "when did we last reconcile" — a run that
  // produced zero findings still counts (max(created_at) over rows would miss it).
  const { data: last } = await supabase
    .from("reconciliation_runs").select("finished_at")
    .eq("user_id", userId).not("finished_at", "is", null)
    .order("finished_at", { ascending: false }).limit(1).maybeSingle()
  const lastRun = last?.finished_at as string | undefined
  if (!lastRun) return false // never reconciled → not fresh
  if (Date.now() - new Date(lastRun).getTime() > RECONCILE_FRESH_FLOOR_MS) return false // time floor → run

  const [bills, twob] = await Promise.all([
    supabase.from("document_extractions").select("id", { count: "exact", head: true })
      .eq("user_id", userId).is("deleted_at", null).eq("status", "done").or(`created_at.gt.${lastRun},updated_at.gt.${lastRun}`),
    supabase.from("gstr2b_snapshots").select("id", { count: "exact", head: true })
      .eq("user_id", userId).eq("is_current", true).gt("created_at", lastRun),
  ])
  return (bills.count ?? 0) === 0 && (twob.count ?? 0) === 0 // no new inputs → fresh → skip
}

export function reconcileForUser(userId: string, opts?: { gated?: boolean; trigger?: string }): Promise<ReconcileResult> {
  const existing = inflightReconciles.get(userId)
  if (existing) {
    console.log(`[reconcile] user=${userId} joining in-flight run`)
    return existing
  }
  const run = reconcileForUserInner(userId, opts?.gated ?? false, opts?.trigger ?? (opts?.gated ? "cron" : "manual"))
    .finally(() => inflightReconciles.delete(userId))
  inflightReconciles.set(userId, run)
  return run
}

async function reconcileForUserInner(userId: string, gated: boolean, trigger: string): Promise<ReconcileResult> {
  const supabase = createServerClient()
  const tag = `[reconcile] user=${userId}`
  const t0 = Date.now()
  const startedAtIso = new Date(t0).toISOString()

  // Freshness gate (daily-cron backstop only): if a recent reactive run already
  // covered every input, skip the whole cascade — zero AI calls. The reactive path
  // and agent refresh pass gated=false, so a real change always re-matches.
  if (gated && await isReconcileFresh(supabase, userId)) {
    console.log(`${tag} gated — prior result still fresh, skipping`)
    return { gstin: "", bills: 0, findings: 0, byState: {}, aiCalls: 0, unbooked: 0, skipped: true }
  }

  const { data: cred } = await supabase.from("gst_credentials").select("gstin").eq("user_id", userId).maybeSingle()
  const ownGstin = cred?.gstin ? (normGstin(cred.gstin) ?? cred.gstin) : null
  if (!ownGstin) { console.warn(`${tag} no GSTIN — skipping`); return { gstin: "", bills: 0, findings: 0, byState: {}, aiCalls: 0, unbooked: 0 } }

  // Bills (inward purchases only). Join to the PARENT document and require it
  // un-deleted: the parent `documents.deleted_at` is the single source of truth
  // for soft-delete (the extraction's own deleted_at can diverge), mirroring
  // lib/documents.ts.
  const { data: billRows } = await supabase
    .from("document_extractions")
    .select("id, vendor_gstin, vendor_name, buyer_gstin, invoice_number, invoice_date, taxable_amount, cgst_amount, sgst_amount, igst_amount, cess_amount, total_amount, itc_scenario, documents!inner(deleted_at)")
    .eq("user_id", userId).is("deleted_at", null).eq("status", "done")
    .is("documents.deleted_at", null)

  const bills: Bill[] = (billRows ?? [])
    .filter((b) => {
      // A superseded extraction is the OLD copy of a corrected re-send; the keeper
      // reconciles in its place. Letting it through would consume the keeper's 2B
      // candidate (or land as a phantom missing_in_2b, inflating at-risk tax).
      if (b.itc_scenario === "superseded") return false
      const v = normGstin(b.vendor_gstin)
      const buyer = normGstin(b.buyer_gstin)
      if (buyer === ownGstin) return true              // buyer is us → our purchase
      // Buyer is a VALID other GSTIN → billed to someone else, so it is NOT our ITC
      // (a bill forwarded for reference / by mistake). Exclude — but only when the
      // buyer parses to a real GSTIN, so an uncaptured/malformed buyer still gets the
      // benefit of the doubt and is kept as a purchase below (e.g. NIMIK, buyer null).
      if (buyer && buyer !== ownGstin) return false
      return !!v && v !== ownGstin     // buyer unknown, vendor isn't us → a purchase
    })
    .map((b) => {
      const tax = Number(b.cgst_amount ?? 0) + Number(b.sgst_amount ?? 0) + Number(b.igst_amount ?? 0) + Number(b.cess_amount ?? 0)
      return {
        id: b.id as string,
        vendorGstin: b.vendor_gstin as string | null,
        vendorName: b.vendor_name as string | null,
        invoiceNumber: b.invoice_number as string | null,
        invoiceDate: b.invoice_date as string | null,
        taxable: Number(b.taxable_amount ?? 0),
        tax: r2(tax),
        total: b.total_amount === null ? null : Number(b.total_amount),
        itcScenario: b.itc_scenario as string | null,
        _ninum: normInum(b.invoice_number as string), _tail: digitTail(b.invoice_number as string), _dkey: dateKey(b.invoice_date as string),
      }
    })

  // Candidate pool: 2B (all months) + 2A (rolling-window periods only).
  // The 2A read is window-filtered so stale/out-of-window seed snapshots
  // (e.g. the 052025 seed) can't surface as phantom "unbooked" findings.
  // (Full lifecycle gating — is_current/status on gstr2a_snapshots — needs a
  // migration; this window filter is the code-only mitigation.)
  const periods = windowPeriods()
  // `twob` mirrors getCreditData's snapshot scope (is_current/ready, in-window) so
  // the cdnr note keys we derive line up exactly with the cdnr rows getCreditData
  // already netted into credit.invoices.
  const [credit, { data: twoa }, { data: twob }] = await Promise.all([
    getCreditData(userId).catch((e) => { console.error(`${tag} 2B read failed:`, e instanceof Error ? e.message : e); return null }),
    supabase.from("gstr2a_snapshots").select("retperiod, raw_payload").eq("user_id", userId).in("retperiod", periods),
    supabase.from("gstr2b_snapshots").select("rtnprd, raw_payload").eq("user_id", userId).eq("is_current", true).eq("status", "ready").in("rtnprd", periods),
  ])
  // A failed 2B read must ABORT the run, not degrade it: with an empty 2B pool the
  // cascade would conclude missing_in_2b for nearly every bill and then PERSIST
  // that catastrophe over the previous correct results. (A user with genuinely no
  // 2B data returns an empty CreditData object, not null — this only fires on error.)
  if (credit === null) {
    throw new Error("2B candidate read failed — aborting reconcile so prior results are preserved")
  }
  const noteKeys = cdnrNoteKeys((twob ?? []) as Array<{ rtnprd: string; raw_payload: unknown }>)
  const rawCandidates: Candidate[] = [
    ...from2b(credit.invoices, noteKeys),
    ...((twoa ?? []).flatMap((r) => from2a(r.raw_payload, r.retperiod as string))),
  ]
  // Cross-source dedupe: once a month's 2B lands, the same supplier invoice exists
  // in BOTH that month's 2B and its (persistent) 2A snapshot. Without deduping,
  // every bill match leaves the twin unmatched → one phantom "unbooked" finding per
  // real invoice (and unmatched invoices double their unbooked tax). Key by
  // period|supplier|normalized-inum; 2B rows come first in the array, so keeping
  // the first occurrence prefers the richer 2B copy (imsStatus, notes). Rows
  // without a usable key (no inum) are kept as-is.
  const seenTwin = new Set<string>()
  const candidates: Candidate[] = rawCandidates.filter((c) => {
    if (!c._ninum) return true
    const key = `${c.period}|${c.supplierGstin}|${c._ninum}`
    if (seenTwin.has(key)) return false
    seenTwin.add(key)
    return true
  })
  console.log(`${tag} ${bills.length} inward bills, ${candidates.length} candidates (2B+2A, ${rawCandidates.length - candidates.length} cross-source twins deduped)`)

  // Run the cascade.
  const ctx = { aiCalls: 0 }
  const findings: Finding[] = []
  for (const bill of bills) findings.push(await reconcileBill(bill, candidates, ctx))

  // Reverse pass — candidates never matched to a bill = unbooked (2B-side findings).
  // (Only flag claimable 2B docs; skip rejected/pending which aren't ITC anyway.)
  // Skip cdnr notes: a credit/debit note nets against the b2b invoice it relates
  // to and has no standalone purchase bill, so it must not surface as a phantom
  // unbooked finding (a credit note would also carry a confusing negative tax).
  for (const c of candidates) {
    if (c._matched) continue
    if (c._note) continue
    if (c.source === "2b" && c.imsStatus === "rejected") continue
    const src = c.source === "2b" ? "GSTR-2B" : "GSTR-2A"
    findings.push({
      bill_id: null, state: "unbooked", tier: "none", match: c, tax_amount: c.tax,
      reasoning: `In your ${src} — forward the bill to confirm it's yours.`,
    })
  }

  // Persist via the reconcile_record_run RPC: inserts a reconciliation_runs row,
  // SUPERSEDES the prior finding set (is_current=false — history is kept, never
  // deleted), inserts the new set with run_id + is_current=true, and applies
  // retention (newest 30 runs / 90 days per user), all in ONE transaction. A
  // mid-swap failure rolls back, so the table is never transiently emptied and
  // never carries two "current" sets. An empty findings list supersedes the prior
  // set and inserts nothing (a valid "all clean" run, still recorded).
  const rows = findings.map((f) => ({
    bill_id: f.bill_id,
    state: f.state,
    tier: f.tier,
    match_source: f.match?.source ?? null,
    matched_period: f.match?.period ?? null,
    matched_ref: f.match?.id ?? null,
    matched_supplier_gstin: f.match?.supplierGstin ?? null,
    matched_supplier_name: f.match?.supplierName ?? null,
    matched_inum: f.match?.invoiceNo ?? null,
    matched_date: f.match?.invoiceDate ?? null,
    matched_taxable: f.match?.taxable ?? null,
    matched_tax: f.match?.tax ?? null,
    tax_amount: r2(f.tax_amount),
    ai_verdict: f.ai?.verdict ?? null,
    ai_confidence: f.ai?.confidence ?? null,
    // The full "why" for EVERY finding (all tiers), persisted for audit/transparency.
    ai_reasoning: f.reasoning ?? f.ai?.reasoning ?? null,
    ai_model: f.ai?.model ?? null,
  }))
  const { data: runId, error: swapErr } = await supabase.rpc("reconcile_record_run", {
    p_user_id: userId,
    p_gstin: ownGstin,
    p_trigger: trigger,
    p_meta: { bills_in: bills.length, candidates_in: candidates.length, ai_calls: ctx.aiCalls, started_at: startedAtIso },
    p_rows: rows,
  })
  if (swapErr) throw new Error(`reconcile_record_run failed: ${swapErr.message}`)

  // Notify on what CHANGED vs the previous run — new at-risk bills and credit
  // that landed. Fire-and-forget: a notification hiccup never fails a reconcile.
  if (typeof runId === "string") {
    void emitReconChangeEvents(userId, runId).catch((e) =>
      console.error(`${tag} change-event emit failed:`, e instanceof Error ? e.message : e))
  }

  const byState: Record<string, number> = {}
  for (const f of findings) byState[f.state] = (byState[f.state] ?? 0) + 1
  const unbooked = byState["unbooked"] ?? 0
  console.log(`${tag} done in ${Date.now() - t0}ms — run=${runId} ${findings.length} findings, ${ctx.aiCalls} AI calls, states=${JSON.stringify(byState)}`)
  return { gstin: ownGstin, bills: bills.length, findings: findings.length, byState, aiCalls: ctx.aiCalls, unbooked }
}

/** Diff the just-finished run against its predecessor and enqueue notification
 *  events for the changes worth telling the owner about: bills that NEWLY went
 *  at-risk (vendor hasn't filed) and previously-at-risk credit that LANDED.
 *  Dedupe keys carry the run id, so the same transition can't re-notify, while a
 *  bill that flaps (lands, then goes missing again in a later run) legitimately can. */
async function emitReconChangeEvents(userId: string, runId: string): Promise<void> {
  const supabase = createServerClient()
  const { data: runs } = await supabase
    .from("reconciliation_runs")
    .select("id")
    .eq("user_id", userId)
    .order("started_at", { ascending: false })
    .limit(2)
  const prevRunId = runs?.[1]?.id as string | undefined
  if (!prevRunId || runs?.[0]?.id !== runId) return // first-ever run, or we lost a race — nothing to diff

  const diff = await diffRuns(userId, runId, prevRunId)
  if (!diff.newAtRisk.length && !diff.resolved.length) return

  // Vendor/invoice context for the brief (one query for all changed bills).
  const billIds = [...diff.newAtRisk, ...diff.resolved].map((x) => x.billId)
  const { data: billRows } = await supabase
    .from("document_extractions")
    .select("id, vendor_name, invoice_number")
    .in("id", billIds)
  const billInfo = new Map((billRows ?? []).map((b) => [b.id as string, { vendor: b.vendor_name as string | null, invoiceNo: b.invoice_number as string | null }]))

  for (const f of diff.newAtRisk) {
    const info = billInfo.get(f.billId)
    void enqueue(userId, "recon_risk_new", {
      vendor: info?.vendor ?? null,
      invoiceNo: info?.invoiceNo ?? null,
      tax: f.tax,
    }, { dedupeKey: `recon_risk:${userId}:${f.billId}:${runId}` })
  }
  for (const f of diff.resolved) {
    const info = billInfo.get(f.billId)
    void enqueue(userId, "itc_landed", {
      vendor: info?.vendor ?? null,
      invoiceNo: info?.invoiceNo ?? null,
      tax: f.tax,
    }, { dedupeKey: `itc_landed:${userId}:${f.billId}:${runId}` })
  }
}

export async function reconcileByGstin(gstin: string): Promise<ReconcileResult> {
  const supabase = createServerClient()
  const { data } = await supabase.from("gst_credentials").select("user_id").eq("gstin", gstin.trim().toUpperCase()).maybeSingle()
  if (!data?.user_id) throw new Error(`no GST session for ${gstin}`)
  return reconcileForUser(data.user_id as string)
}

// ── Dashboard read ────────────────────────────────────────────────────

// Canonical 16(4) math lives in lib/gst/fy.ts; re-exported here so existing
// importers (vendors.ts) keep working without churn.
export { is164Expired } from "@/lib/gst/fy"

export interface ReconSide {
  name: string | null
  gstin: string | null
  invoiceNo: string | null
  date: string | null
  taxable: number | null
  tax: number | null
}
export interface ReconFinding {
  id: string
  /** The bill (document_extractions id) this finding is about — null for unbooked.
   *  Stable across runs, so history diffs and "changed" chips key on it. */
  billId: string | null
  state: ReconState
  tier: "exact" | "fuzzy" | "ai" | "none"
  bill: ReconSide | null         // the purchase bill (null for unbooked)
  matched: ReconSide | null      // the 2B/2A invoice (null for at-risk/review)
  matchSource: "2b" | "2a" | null
  taxAmount: number
  /** Plain-English "why" for this finding, with the data points that decided it. */
  reasoning: string | null
  /** The concrete signals, for a checklist UI. */
  signals: MatchSignals
  aiReasoning: string | null     // alias of reasoning (kept for back-compat)
}

export interface MatchSignals {
  invoice: "exact" | "tail" | "partial" | "none" | null   // invoice-number agreement
  dateDeltaDays: number | null                            // days between bill & matched
  valueMatch: boolean | null                              // taxable within tolerance
  source: "2b" | "2a" | null
}
export interface ReconView {
  gstin: string | null
  summary: {
    totalBills: number
    matched: number              // exact+fuzzy+ai (auto-resolved)
    needsAttention: number       // value_mismatch + ims_rejected (real portal match, detail off)
    notClaimable: number         // missing_in_2b but 17(5)-blocked / 16(4)-expired / reverse-charge — nothing to chase
    atRisk: number               // missing_in_2b (vendor didn't file)
    atRiskTax: number
    review: number               // needs_review (the only human queue)
    unbooked: number             // 2B/2A invoices with no bill
    duplicates: number           // same bill forwarded twice — counted once (no portal side)
    reconciledPct: number        // matched / totalBills
  }
  atRisk: ReconFinding[]
  review: ReconFinding[]
  attention: ReconFinding[]      // value_mismatch / ims_rejected (bill ↔ portal, detail differs)
  notClaimable: ReconFinding[]   // missing_in_2b but blocked/expired/reverse-charge — not "found", not chaseable
  matched: ReconFinding[]        // exact/fuzzy/ai — the auto-reconciled bills (bill ↔ portal both present)
  duplicates: ReconFinding[]     // same bill forwarded twice (bill-vs-bill, NOT a portal miss)
  unbooked: ReconFinding[]
  lastRun: string | null
  /** The run that produced this view (null before the first post-history run). */
  runId: string | null
  runTrigger: string | null
}

const MATCHED = new Set<ReconState>(["matched_exact", "matched_fuzzy", "matched_ai"])
// Items with a genuine 2B/2A counterpart whose detail is off. `duplicate` is NOT here —
// a duplicate has no portal side (same bill captured twice), so it gets its own bucket.
const ATTENTION = new Set<ReconState>(["value_mismatch", "ims_rejected"])

export async function getReconciliation(userId: string): Promise<ReconView> {
  const supabase = createServerClient()
  // Embed the bill AND its parent document's soft-delete flag (documents!inner —
  // mirrors the writer at reconcileForUser, where the parent `documents.deleted_at`
  // is the single source of truth for soft-delete). Without this guard a finding
  // whose bill's parent document was deleted after the last recon run keeps
  // rendering as a ghost. PostgREST nulls (not drops) the embed when the !inner
  // filter excludes the parent, so we filter those rows out below.
  const [{ data }, { data: runRow }] = await Promise.all([
    supabase
      .from("reconciliation_results")
      .select("id, gstin, state, tier, match_source, matched_period, matched_supplier_gstin, matched_supplier_name, matched_inum, matched_date, matched_taxable, matched_tax, tax_amount, ai_reasoning, updated_at, bill_id, bill:document_extractions(vendor_name, vendor_gstin, invoice_number, invoice_date, taxable_amount, cgst_amount, sgst_amount, igst_amount, cess_amount, itc_blocked, itc_scenario, documents!inner(deleted_at))")
      .eq("user_id", userId)
      // Only the CURRENT run's findings — history rows (is_current=false) exist now
      // and would double every figure if they leaked in here.
      .eq("is_current", true),
    supabase
      .from("reconciliation_runs")
      .select("id, trigger, finished_at")
      .eq("user_id", userId)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  // Drop any already-persisted findings whose portal match is OUT of the rolling
  // window (e.g. seed 042025/052025 rows left in reconciliation_results from a
  // prior run). A finding with NO matched_period is a bill-side result
  // (missing_in_2b / duplicate / needs_review) and is always kept.
  const winSet = new Set(windowPeriods())
  const rows = (data ?? []).filter((r: Record<string, any>) => {
    const p = r.matched_period as string | null
    if (p && !winSet.has(p)) return false
    // Soft-delete guard: a finding tied to a bill (bill_id set) must still resolve
    // to a live bill whose parent document isn't soft-deleted. PostgREST nulls the
    // `bill` embed when the documents!inner filter excludes the parent, so a
    // non-null bill_id with a null embed (or a deleted parent) is a ghost — drop it.
    // Unbooked / at-risk / review findings carry bill_id=null and are always kept.
    if (r.bill_id != null) {
      const b = Array.isArray(r.bill) ? r.bill[0] : r.bill
      if (!b) return false
      const doc = Array.isArray(b.documents) ? b.documents[0] : b.documents
      if (!doc || doc.deleted_at != null) return false
    }
    return true
  })
  const now = new Date()
  const findings: (ReconFinding & { _state: ReconState; _blocked: boolean; _expired: boolean; _rcm: boolean })[] = rows.map((r: Record<string, any>) => {
    const b = Array.isArray(r.bill) ? r.bill[0] : r.bill
    const billSide: ReconSide | null = b ? {
      name: b.vendor_name ?? null, gstin: b.vendor_gstin ?? null,
      invoiceNo: b.invoice_number ?? null, date: b.invoice_date ?? null,
      taxable: b.taxable_amount === null ? null : Number(b.taxable_amount),
      tax: r2(Number(b.cgst_amount ?? 0) + Number(b.sgst_amount ?? 0) + Number(b.igst_amount ?? 0) + Number(b.cess_amount ?? 0)),
    } : null
    const matchedSide: ReconSide | null = r.matched_inum || r.matched_supplier_gstin ? {
      name: r.matched_supplier_name ?? null, gstin: r.matched_supplier_gstin ?? null,
      invoiceNo: r.matched_inum ?? null, date: r.matched_date ?? null,
      taxable: r.matched_taxable === null ? null : Number(r.matched_taxable),
      tax: r.matched_tax === null ? null : Number(r.matched_tax),
    } : null
    // Recompute the concrete signals from both sides for a checklist UI.
    const signals: MatchSignals = (() => {
      if (!billSide || !matchedSide) return { invoice: null, dateDeltaDays: null, valueMatch: null, source: r.match_source ?? null }
      const bn = normInum(billSide.invoiceNo), mn = normInum(matchedSide.invoiceNo)
      const bt = digitTail(billSide.invoiceNo), mt = digitTail(matchedSide.invoiceNo)
      const invoice: MatchSignals["invoice"] =
        bn && bn === mn ? "exact"
        : bt && mt && bt === mt ? "tail"
        : bn && mn && (bn.includes(mn) || mn.includes(bn)) ? "partial"
        : "none"
      const bk = dateKey(billSide.date), mk = dateKey(matchedSide.date)
      const dateDeltaDays = bk && mk ? daysApart(bk, mk) : null
      const valueMatch = billSide.taxable != null && matchedSide.taxable != null ? valueClose(billSide.taxable, matchedSide.taxable) : null
      return { invoice, dateDeltaDays, valueMatch, source: r.match_source ?? null }
    })()
    return {
      id: r.id, billId: (r.bill_id as string) ?? null, state: r.state, _state: r.state, tier: r.tier,
      bill: billSide, matched: matchedSide,
      matchSource: r.match_source ?? null,
      taxAmount: Number(r.tax_amount ?? 0),
      reasoning: r.ai_reasoning ?? null,
      signals,
      aiReasoning: r.ai_reasoning ?? null,
      _blocked: !!b?.itc_blocked,
      _expired: is164Expired(b?.invoice_date, now),
      _rcm: b?.itc_scenario === "reverse_charge",
    }
  })

  let matched = 0, attention = 0, atRiskN = 0, atRiskTax = 0, review = 0, unbooked = 0, dupes = 0, notClaimable = 0
  const atRiskArr: ReconFinding[] = [], reviewArr: ReconFinding[] = [], attentionArr: ReconFinding[] = [], unbookedArr: ReconFinding[] = [], duplicatesArr: ReconFinding[] = [], matchedArr: ReconFinding[] = [], notClaimableArr: ReconFinding[] = []
  for (const f of findings) {
    if (MATCHED.has(f._state)) { matched++; matchedArr.push(f) }
    // CANONICAL at-risk rule (must stay byte-identical with getVendors):
    //   at-risk = missing_in_2b AND NOT (17(5)-blocked OR 16(4)-expired OR reverse-charge).
    // Blocked → legally unclaimable even if the vendor files. Expired → forfeit.
    // Reverse charge → YOU pay the tax and claim it via your own 3B; the vendor's
    // filing doesn't gate it, so chasing them is wrong advice. All three go to
    // needs-attention, keeping recon.summary.atRiskTax === vendors.totals.atRiskTax.
    else if (f._state === "missing_in_2b" && (f._blocked || f._expired || f._rcm)) { notClaimable++; notClaimableArr.push(f) }
    else if (f._state === "missing_in_2b") { atRiskN++; atRiskTax += f.taxAmount; atRiskArr.push(f) }
    else if (f._state === "needs_review") { review++; reviewArr.push(f) }
    else if (f._state === "duplicate") { dupes++; duplicatesArr.push(f) }
    else if (f._state === "unbooked") { unbooked++; unbookedArr.push(f) }
    else if (ATTENTION.has(f._state)) { attention++; attentionArr.push(f) }
  }
  // A duplicate isn't a distinct bill to reconcile (it's a re-send), so it's out of the denominator too.
  const totalBills = findings.filter((f) => f._state !== "unbooked" && f._state !== "duplicate").length
  const lastRun = rows.reduce<string | null>((m, r: any) => (r.updated_at && (!m || r.updated_at > m) ? r.updated_at : m), null)

  const sortByTax = (a: ReconFinding, b: ReconFinding) => b.taxAmount - a.taxAmount
  return {
    // The user's OWN GSTIN (stored on every row), not a vendor's derived from findings.
    gstin: (rows[0]?.gstin as string) ?? null,
    summary: {
      totalBills, matched, needsAttention: attention, notClaimable,
      atRisk: atRiskN, atRiskTax: r2(atRiskTax), review, unbooked, duplicates: dupes,
      reconciledPct: totalBills > 0 ? Math.round((matched / totalBills) * 100) : 100,
    },
    atRisk: atRiskArr.sort(sortByTax),
    review: reviewArr.sort(sortByTax),
    attention: attentionArr.sort(sortByTax),
    notClaimable: notClaimableArr.sort(sortByTax),
    matched: matchedArr.sort(sortByTax),
    duplicates: duplicatesArr.sort(sortByTax),
    unbooked: unbookedArr.sort(sortByTax),
    lastRun: (runRow?.finished_at as string) ?? lastRun,
    runId: (runRow?.id as string) ?? null,
    runTrigger: (runRow?.trigger as string) ?? null,
  }
}

// ── Run history reads ─────────────────────────────────────────────────

export interface ReconRunSummary {
  id: string
  trigger: string
  startedAt: string
  finishedAt: string | null
  billsIn: number | null
  aiCalls: number | null
  counts: Record<string, number>
  /** Per-state change vs the PREVIOUS run (newer − older); null for the oldest
   *  run in the page (nothing to diff against). Only non-zero states included. */
  deltas: Record<string, number> | null
}

/** The run ledger, newest first, with per-state deltas — "what changed each time". */
export async function getReconHistory(userId: string, limit = 20): Promise<ReconRunSummary[]> {
  const supabase = createServerClient()
  // +1 so the oldest visible run still gets a delta against its predecessor.
  const { data } = await supabase
    .from("reconciliation_runs")
    .select("id, trigger, started_at, finished_at, bills_in, ai_calls, counts")
    .eq("user_id", userId)
    .order("started_at", { ascending: false })
    .limit(limit + 1)

  const rows = data ?? []
  const out: ReconRunSummary[] = rows.slice(0, limit).map((r, i) => {
    const counts = (r.counts ?? {}) as Record<string, number>
    const prev = rows[i + 1] ? ((rows[i + 1].counts ?? {}) as Record<string, number>) : null
    let deltas: Record<string, number> | null = null
    if (prev) {
      deltas = {}
      for (const k of new Set([...Object.keys(counts), ...Object.keys(prev)])) {
        const d = (counts[k] ?? 0) - (prev[k] ?? 0)
        if (d !== 0) deltas[k] = d
      }
    }
    return {
      id: r.id as string,
      trigger: (r.trigger as string) ?? "unknown",
      startedAt: r.started_at as string,
      finishedAt: (r.finished_at as string) ?? null,
      billsIn: r.bills_in === null ? null : Number(r.bills_in),
      aiCalls: r.ai_calls === null ? null : Number(r.ai_calls),
      counts,
      deltas,
    }
  })
  return out
}

export interface ReconRunDiff {
  /** Bills newly missing_in_2b in the newer run (weren't in the older one). */
  newAtRisk: { billId: string; tax: number }[]
  /** Bills newly needs_review. */
  newReview: { billId: string; tax: number }[]
  /** Bills that were at-risk/review in the older run and are now matched — landed. */
  resolved: { billId: string; tax: number }[]
  /** 2B/2A refs newly unbooked (keyed on matched_ref — unbooked rows have no bill). */
  newUnbooked: { ref: string; tax: number }[]
  /** Every bill whose state changed between the runs (for "changed" UI chips). */
  changedBillIds: string[]
}

/** Set-diff two runs' findings. This is the WS4 notification producer's input:
 *  "2 new at-risk, 1 landed" — computed from history, not re-derived. */
export async function diffRuns(userId: string, runId: string, prevRunId: string): Promise<ReconRunDiff> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("reconciliation_results")
    .select("run_id, bill_id, matched_ref, state, tax_amount")
    .eq("user_id", userId)
    .in("run_id", [runId, prevRunId])

  type Slim = { state: ReconState; tax: number }
  const cur = new Map<string, Slim>(), prev = new Map<string, Slim>()
  const curUnbooked = new Map<string, number>(), prevUnbooked = new Set<string>()
  for (const r of data ?? []) {
    const slim: Slim = { state: r.state as ReconState, tax: Number(r.tax_amount ?? 0) }
    const isCur = r.run_id === runId
    if (r.bill_id) (isCur ? cur : prev).set(r.bill_id as string, slim)
    else if (r.state === "unbooked" && r.matched_ref) {
      if (isCur) curUnbooked.set(r.matched_ref as string, slim.tax)
      else prevUnbooked.add(r.matched_ref as string)
    }
  }

  const newAtRisk: ReconRunDiff["newAtRisk"] = [], newReview: ReconRunDiff["newReview"] = []
  const resolved: ReconRunDiff["resolved"] = [], changed = new Set<string>()
  for (const [billId, c] of cur) {
    const p = prev.get(billId)
    if (p && p.state === c.state) continue
    if (p) changed.add(billId)
    if (c.state === "missing_in_2b" && p?.state !== "missing_in_2b") newAtRisk.push({ billId, tax: c.tax })
    if (c.state === "needs_review" && p?.state !== "needs_review") newReview.push({ billId, tax: c.tax })
    if (MATCHED.has(c.state) && p && (p.state === "missing_in_2b" || p.state === "needs_review")) {
      resolved.push({ billId, tax: c.tax })
    }
  }
  const newUnbooked: ReconRunDiff["newUnbooked"] = []
  for (const [ref, tax] of curUnbooked) if (!prevUnbooked.has(ref)) newUnbooked.push({ ref, tax })

  return { newAtRisk, newReview, resolved, newUnbooked, changedBillIds: [...changed] }
}

export interface BillTimelineHop {
  runId: string
  at: string                 // run started_at
  trigger: string
  state: ReconState
  reasoning: string | null
  matchedRef: string | null
}

/** One bill's state TRANSITIONS across runs (consecutive same-state hops collapsed),
 *  oldest first — "when did this go at-risk, and why". */
export async function getBillTimeline(userId: string, billId: string): Promise<BillTimelineHop[]> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("reconciliation_results")
    .select("state, ai_reasoning, matched_ref, run:reconciliation_runs(id, started_at, trigger)")
    .eq("user_id", userId)
    .eq("bill_id", billId)
    .not("run_id", "is", null)

  const hops = (data ?? [])
    .map((r: Record<string, any>) => {
      const run = Array.isArray(r.run) ? r.run[0] : r.run
      if (!run) return null
      const hop: BillTimelineHop = {
        runId: run.id as string,
        at: run.started_at as string,
        trigger: (run.trigger as string) ?? "unknown",
        state: r.state as ReconState,
        reasoning: (r.ai_reasoning ?? null) as string | null,
        matchedRef: (r.matched_ref ?? null) as string | null,
      }
      return hop
    })
    .filter((h): h is BillTimelineHop => h !== null)
    .sort((a, b) => a.at.localeCompare(b.at))

  // Collapse runs where nothing changed — keep only the hop where a state began.
  const transitions: BillTimelineHop[] = []
  for (const h of hops) {
    if (!transitions.length || transitions[transitions.length - 1].state !== h.state) transitions.push(h)
  }
  return transitions
}
