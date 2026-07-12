// CA portal data layer — referral codes, CA↔client attribution, and the portfolio
// (each client's real GST snapshot, composed from the existing Overview engine).
//
// Tables: ca_profiles, ca_client_links (see 20260706_ca_portal.sql). Every read is
// tolerant of the tables NOT existing yet ("relation does not exist" → treated as
// unprovisioned/empty) so the app can deploy before the migration is applied.

import { createServerClient } from "@/lib/supabase/server"
import { getOverviewVerdict } from "@/lib/gst/overview-verdict"
import { getImsInbox, actionableImsItems } from "@/lib/gst/ims"
import { getReconciliation, type ReconFinding } from "@/lib/gst/reconcile"
import { getDeadlines } from "@/lib/gst/deadlines"
import { getCreditData } from "@/lib/gst/invoices"
import { getVendors } from "@/lib/gst/vendors"
import { getUnclaimedItc } from "@/lib/gst/unclaimed"
import { getGstr1Invoices, getGstReturns } from "@/lib/gst/returns"
import { getLive2a } from "@/lib/gst/sync2a"
import { getUserDocuments } from "@/lib/documents"
import crypto from "crypto"

export interface CaInfo {
  firm: string
  name: string
  code: string
}

export interface CaClientRow {
  id: string
  name: string
  gstin: string
  state: string
  health: "healthy" | "watch" | "at_risk"
  score: number
  claimable: number
  atRisk: number
  unclaimed: number
  deadlineLabel: string
  deadlineDays: number
  ims: number
  reconExceptions: number
  lastSync: string
  filingBehind: boolean
  viaReferral: boolean
  trend: number[]
}

/** A missing table (migration not applied yet) must not crash the app. */
function isMissingTable(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null
  return !!e && (e.code === "42P01" || e.code === "PGRST205" || /relation .* does not exist/i.test(e.message ?? ""))
}

// ── referral code ──────────────────────────────────────────────────────
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789" // no I/L/O/0/1 (unambiguous)
function genCode(): string {
  // crypto.randomInt is unbiased (rejection-sampled) — plain byte % 31 over-weights
  // the first 8 chars (256 % 31 = 8), which matters because the code doubles as a
  // bearer credential that grants a CA read access + payout attribution.
  let s = ""
  for (let i = 0; i < 5; i++) s += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)]
  return `RKN-CA-${s}`
}

/** Ensure a CA has a profile + referral code; returns their CaInfo (null if the CA
 *  portal tables aren't provisioned yet). */
export async function getOrCreateCaProfile(userId: string, fallbackName?: string): Promise<CaInfo | null> {
  const supabase = createServerClient()
  try {
    const { data: existing, error } = await supabase
      .from("ca_profiles").select("firm_name, referral_code").eq("user_id", userId).maybeSingle()
    if (error && !isMissingTable(error)) throw error
    if (error && isMissingTable(error)) return null
    if (existing) {
      return { firm: (existing.firm_name as string) || fallbackName || "Your firm", name: fallbackName || "", code: existing.referral_code as string }
    }
    // Create — retry a few times on the (astronomically unlikely) code collision.
    for (let attempt = 0; attempt < 6; attempt++) {
      const code = genCode()
      const { error: insErr } = await supabase.from("ca_profiles").insert({ user_id: userId, firm_name: fallbackName ?? null, referral_code: code })
      if (!insErr) return { firm: fallbackName || "Your firm", name: fallbackName || "", code }
      if (isMissingTable(insErr)) return null
      if (insErr.code === "23505") {
        // 23505 is EITHER a user_id PK race (a concurrent tab already made the
        // profile) OR a referral_code collision. Re-read by user_id: if a row now
        // exists it's the PK race → honour get-or-create; else it's a real code
        // clash → loop with a fresh code.
        const { data: row } = await supabase.from("ca_profiles").select("firm_name, referral_code").eq("user_id", userId).maybeSingle()
        if (row) return { firm: (row.firm_name as string) || fallbackName || "Your firm", name: fallbackName || "", code: row.referral_code as string }
        continue
      }
      throw insErr // not a unique violation → real error
    }
    throw new Error("Could not allocate a unique CA referral code.")
  } catch (e) {
    if (isMissingTable(e)) return null
    console.error("[ca/portal] getOrCreateCaProfile failed:", e instanceof Error ? e.message : e)
    return null
  }
}

// ── attribution (owner REQUESTS a CA; CA approves) ─────────────────────
export type LinkResult =
  | { ok: true; status: "pending" | "active"; caFirm: string }
  | { ok: false; error: "invalid_code" | "self" | "unprovisioned" | "failed" }

/** Owner submits a CA's referral code → creates a PENDING link (the CA must approve
 *  it before it grants portfolio access / payout). Idempotent. */
export async function requestCaLink(clientUserId: string, rawCode: string): Promise<LinkResult> {
  const supabase = createServerClient()
  const code = (rawCode ?? "").trim().toUpperCase()
  if (!code) return { ok: false, error: "invalid_code" }
  try {
    const { data: ca, error } = await supabase
      .from("ca_profiles").select("user_id, firm_name").eq("referral_code", code).maybeSingle()
    if (error && isMissingTable(error)) return { ok: false, error: "unprovisioned" }
    if (error) throw error
    if (!ca) return { ok: false, error: "invalid_code" }
    const caUserId = ca.user_id as string
    if (caUserId === clientUserId) return { ok: false, error: "self" }

    // request_ca_link → 'pending' | 'already_pending' | 'already_active' | 'self'.
    const { data: res, error: rpcErr } = await supabase.rpc("request_ca_link", { p_client: clientUserId, p_ca: caUserId, p_code: code })
    if (rpcErr) {
      if (isMissingTable(rpcErr) || rpcErr.code === "PGRST202") return { ok: false, error: "unprovisioned" }
      throw rpcErr
    }
    if (res === "self") return { ok: false, error: "self" }
    return { ok: true, status: res === "already_active" ? "active" : "pending", caFirm: (ca.firm_name as string) || "your CA" }
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: "unprovisioned" }
    console.error("[ca/portal] requestCaLink failed:", e instanceof Error ? e.message : e)
    return { ok: false, error: "failed" }
  }
}

/** The CA a client is linked to OR has a pending request with (owner-side card). */
export async function getClientCa(clientUserId: string): Promise<{ firm: string; code: string; status: "active" | "pending" } | null> {
  const supabase = createServerClient()
  try {
    const { data: links, error } = await supabase
      .from("ca_client_links").select("ca_user_id, referral_code, status")
      .eq("client_user_id", clientUserId).in("status", ["active", "pending"])
    if (error && isMissingTable(error)) return null
    if (error) throw error
    if (!links?.length) return null
    const link = links.find((l) => l.status === "active") ?? links[0]
    const { data: prof } = await supabase.from("ca_profiles").select("firm_name").eq("user_id", link.ca_user_id).maybeSingle()
    return { firm: (prof?.firm_name as string) || "Your CA", code: link.referral_code as string, status: link.status as "active" | "pending" }
  } catch (e) {
    if (isMissingTable(e)) return null
    console.error("[ca/portal] getClientCa failed:", e instanceof Error ? e.message : e)
    return null
  }
}

// ── CA-side approval (pending requests) ────────────────────────────────
export interface CaPendingRequest { linkId: string; clientName: string; clientGstin: string | null; code: string; requestedAt: string | null }

/** Pending link requests awaiting this CA's approval. */
export async function getCaPendingRequests(caUserId: string): Promise<CaPendingRequest[]> {
  const supabase = createServerClient()
  try {
    const { data: links, error } = await supabase
      .from("ca_client_links").select("id, client_user_id, referral_code, created_at")
      .eq("ca_user_id", caUserId).eq("status", "pending").order("created_at", { ascending: true })
    if (error) { if (isMissingTable(error)) return []; throw error }
    if (!links?.length) return []
    return await Promise.all(links.map(async (l) => {
      const [{ data: user }, { data: cred }] = await Promise.all([
        supabase.from("users").select("name").eq("id", l.client_user_id).maybeSingle(),
        supabase.from("gst_credentials").select("gstin").eq("user_id", l.client_user_id).maybeSingle(),
      ])
      return {
        linkId: l.id as string,
        clientName: (user?.name as string) || "A business",
        clientGstin: (cred?.gstin as string) ?? null,
        code: l.referral_code as string,
        requestedAt: (l.created_at as string) ?? null,
      }
    }))
  } catch (e) {
    if (isMissingTable(e)) return []
    console.error("[ca/portal] getCaPendingRequests failed:", e instanceof Error ? e.message : e)
    return []
  }
}

/** CA approves a pending link (atomic: revokes the client's prior active CA + activates
 *  this one). The RPC filters on ca_user_id, so a CA can only approve their OWN requests. */
export async function approveCaLink(caUserId: string, linkId: string): Promise<{ ok: boolean }> {
  const supabase = createServerClient()
  try {
    const { data, error } = await supabase.rpc("approve_ca_link", { p_link: linkId, p_ca: caUserId })
    if (error) throw error
    return { ok: data === "active" }
  } catch (e) {
    console.error("[ca/portal] approveCaLink failed:", e instanceof Error ? e.message : e)
    return { ok: false }
  }
}

/** CA rejects a pending link. Ownership enforced in the RPC. */
export async function rejectCaLink(caUserId: string, linkId: string): Promise<{ ok: boolean }> {
  const supabase = createServerClient()
  try {
    const { data, error } = await supabase.rpc("reject_ca_link", { p_link: linkId, p_ca: caUserId })
    if (error) throw error
    return { ok: data === "rejected" }
  } catch (e) {
    console.error("[ca/portal] rejectCaLink failed:", e instanceof Error ? e.message : e)
    return { ok: false }
  }
}

// ── portfolio (each client's real snapshot) ────────────────────────────
const STATE_BY_CODE: Record<string, string> = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "19": "West Bengal",
  "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "27": "Maharashtra",
  "29": "Karnataka", "32": "Kerala", "33": "Tamil Nadu", "36": "Telangana", "37": "Andhra Pradesh",
}
function stateFromGstin(gstin: string | null): string {
  if (!gstin || gstin.length < 2) return "—"
  return STATE_BY_CODE[gstin.slice(0, 2)] ?? `State ${gstin.slice(0, 2)}`
}
function relTime(iso: string | null): string {
  if (!iso) return "—"
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.round(hrs / 24)}d ago`
}
function health(claimable: number, atRisk: number, filingBehind: boolean, needsYou: number): { health: CaClientRow["health"]; score: number } {
  let score = 92
  if (claimable > 0) score -= Math.min(45, (atRisk / claimable) * 100)
  else if (atRisk > 0) score -= 40
  if (filingBehind) score -= 15
  score -= Math.min(15, needsYou * 3)
  score = Math.max(20, Math.min(98, Math.round(score)))
  return { health: score >= 80 ? "healthy" : score >= 55 ? "watch" : "at_risk", score }
}

/** The CA's whole book: one real snapshot per linked, active client. */
export async function getCaPortfolio(caUserId: string): Promise<CaClientRow[]> {
  const supabase = createServerClient()
  let links: { client_user_id: string }[] = []
  try {
    const { data, error } = await supabase
      .from("ca_client_links").select("client_user_id").eq("ca_user_id", caUserId).eq("status", "active")
    if (error) { if (isMissingTable(error)) return []; throw error }
    links = (data ?? []) as { client_user_id: string }[]
  } catch (e) {
    if (isMissingTable(e)) return []
    console.error("[ca/portal] getCaPortfolio links failed:", e instanceof Error ? e.message : e)
    return []
  }
  if (!links.length) return []

  const rows = await Promise.all(links.map(async ({ client_user_id: id }): Promise<CaClientRow | null> => {
    try {
      const [{ data: user }, { data: cred }, verdict, ims] = await Promise.all([
        supabase.from("users").select("name").eq("id", id).maybeSingle(),
        supabase.from("gst_credentials").select("gstin").eq("user_id", id).maybeSingle(),
        getOverviewVerdict(id).catch(() => null),
        getImsInbox(id).catch(() => null),
      ])
      const gstin = (cred?.gstin as string) ?? ""
      const claimable = Math.round(verdict?.eligible ?? 0)
      const atRisk = Math.round(verdict?.atRiskOutside ?? 0)
      const unclaimed = Math.round(verdict?.recoverableNow ?? 0)
      const filingBehind = !!verdict?.backlog
      const needsYou = verdict?.needsYouCount ?? 0
      const imsCount = ims ? actionableImsItems(ims.items).length : 0
      const { health: h, score } = health(claimable, atRisk, filingBehind, needsYou)
      return {
        id,
        name: (user?.name as string) || gstin || "Client",
        gstin: gstin || "—",
        state: stateFromGstin(gstin),
        health: h, score,
        claimable, atRisk, unclaimed,
        deadlineLabel: verdict?.nearestDeadline?.label ?? "—",
        deadlineDays: verdict?.nearestDeadline?.daysLeft ?? 999,
        ims: imsCount,
        reconExceptions: needsYou,
        lastSync: relTime(verdict?.watching?.updatedAt ?? null),
        filingBehind,
        viaReferral: true,
        trend: [],
      }
    } catch (e) {
      console.error(`[ca/portal] snapshot failed for client ${id}:`, e instanceof Error ? e.message : e)
      return null
    }
  }))
  return rows.filter((r): r is CaClientRow => r !== null)
}

// ── one client's full detail (the CA drill-through "Excel sheet") ───────
export interface CaClientInvoiceRow {
  id: string
  bucket: "at_risk" | "attention" | "review" | "unbooked" | "duplicate" | "matched"
  statusLabel: string
  vendor: string
  gstin: string
  invoiceNo: string
  date: string
  taxable: number | null
  tax: number
  source: "2B" | "2A" | "—"
  reasoning: string
}
export interface CaDeadlineRow { kind: string; title: string; subtitle: string; due: string; daysLeft: number; amount: number | null; urgency: string }
export interface CaImsRow { supplier: string; gstin: string; docNumber: string; date: string; tax: number; section: string; deadline: string | null; pastCutoff: boolean }
export interface CaRegisterRow { supplier: string; gstin: string; invoiceNo: string; date: string; period: string; taxable: number; tax: number; itcAvailable: boolean }
// who's causing the exceptions — supplier rollup
export interface CaVendorRow {
  name: string; gstin: string; invoices: number; totalTax: number
  atRiskTax: number; blockedTax: number; unbooked: number; matched: number
  status: "at_risk" | "blocked" | "unbooked_only" | "ok"; statusLabel: string; lastActivity: string
}
// what to claim — the ITC ledger, one line per bucket
export interface CaItcRow {
  category: string; amount: number; count: number | null; note: string
  tone: "claimable" | "recoverable" | "at_risk" | "blocked" | "lost" | "neutral"
}
// the taxpayer's own books (purchase side of the two-sided truth)
export interface CaPurchaseRow {
  vendor: string; gstin: string; invoiceNo: string; date: string; docType: string
  taxable: number; tax: number; itcScenario: string; itcAmount: number
}
// reference — every source document / invoice on file
export interface CaDocumentRow {
  fileName: string; docType: string; direction: string; party: string
  invoiceNo: string; date: string; amount: number; source: string; status: string; uploaded: string
}
// reference — the client's output tax invoices (GSTR-1 outward B2B sales)
export interface CaSalesRow {
  buyerGstin: string; invoiceNo: string; date: string; period: string; placeOfSupply: string
  taxable: number; igst: number; cgst: number; sgst: number; tax: number; invoiceValue: number
}
// My GST — per-period filing status + amounts (GSTR-1 / 3B / 2B)
export interface CaReturnRow {
  period: string; fy: string
  gstr1Filed: boolean; outwardTaxable: number; outputTax: number
  gstr3bFiled: boolean; claimedItc: number
  itcAvailable: number; docs: number
}
// 2A Live — current-window GSTR-2A supplier rollup (updates before 2B locks)
export interface Ca2aRow {
  supplier: string; gstin: string; invoices: number; taxable: number; tax: number; lastFiled: string
}

export interface CaClientDetail {
  client: { id: string; name: string; gstin: string; state: string }
  summary: {
    claimable: number; atRisk: number; unclaimed: number
    matched: number; needsAttention: number; review: number; unbooked: number
    reconciledPct: number; nextDeadline: string; nextDeadlineDays: number
  }
  rows: CaClientInvoiceRow[]      // 1. Reconciliation — what needs attention
  vendors: CaVendorRow[]          // 2. Vendors — who's causing it
  itcSummary: CaItcRow[]          // 3. ITC Summary — what to claim
  returns: CaReturnRow[]          // 4. Returns (My GST) — per-period filing overview
  register: CaRegisterRow[]       // 5. 2B Register — the GST-portal side of truth
  live2a: Ca2aRow[]               // 6. 2A Live — current-window 2A suppliers
  purchaseRegister: CaPurchaseRow[] // 7. Purchase Register — the taxpayer's books side
  ims: CaImsRow[]                 // 8. IMS — mandatory actions
  deadlines: CaDeadlineRow[]      // 9. Deadlines — time pressure
  documents: CaDocumentRow[]      // 10. Documents — reference (uploaded source files)
  salesInvoices: CaSalesRow[]     // 11. Output Invoices — the client's output tax invoices (GSTR-1 outward B2B)
  lastRun: string | null
}

const STATUS_LABEL: Record<string, string> = {
  missing_in_2b: "At risk", value_mismatch: "Value mismatch", ims_rejected: "IMS rejected",
  needs_review: "Needs review", unbooked: "Unbooked", duplicate: "Duplicate",
  matched_exact: "Reconciled", matched_fuzzy: "Reconciled", matched_ai: "Reconciled",
}

function toInvoiceRow(f: ReconFinding, bucket: CaClientInvoiceRow["bucket"]): CaClientInvoiceRow {
  const side = f.bill ?? f.matched     // unbooked has no bill → use the portal side
  return {
    id: f.id,
    bucket,
    statusLabel: STATUS_LABEL[f.state] ?? f.state,
    vendor: side?.name || side?.gstin || "Unknown vendor",
    gstin: side?.gstin || "—",
    invoiceNo: side?.invoiceNo || "—",
    date: side?.date || "—",
    taxable: side?.taxable ?? null,
    tax: Math.round(f.taxAmount || 0),
    source: f.matchSource === "2b" ? "2B" : f.matchSource === "2a" ? "2A" : "—",
    reasoning: f.reasoning || f.aiReasoning || "",
  }
}

/** The 9-sheet workspace detail for ONE taxpayer — a CA's linked client OR the
 *  business owner themselves — built from that user's own GST data. This does NO
 *  authorization; callers gate access (CA link check, or "it's your own session"). */
async function buildWorkspaceDetail(userId: string): Promise<CaClientDetail | null> {
  const supabase = createServerClient()
  try {
    const [{ data: user }, { data: cred }, recon, verdict, dl, ims, credit, vendorsView, unclaimed, docs, salesRaw, gstReturns, live] = await Promise.all([
      supabase.from("users").select("name").eq("id", userId).maybeSingle(),
      supabase.from("gst_credentials").select("gstin").eq("user_id", userId).maybeSingle(),
      getReconciliation(userId).catch(() => null),
      getOverviewVerdict(userId).catch(() => null),
      getDeadlines(userId).catch(() => null),
      getImsInbox(userId).catch(() => null),
      getCreditData(userId).catch(() => null),
      getVendors(userId).catch(() => null),
      getUnclaimedItc(userId).catch(() => null),
      getUserDocuments(userId).catch(() => []),
      getGstr1Invoices(userId).catch(() => []),
      getGstReturns(userId).catch(() => null),
      getLive2a(userId).catch(() => null),
    ])
    const gstin = (cred?.gstin as string) || (recon?.gstin as string) || ""

    const rows: CaClientInvoiceRow[] = recon ? [
      ...recon.atRisk.map((f) => toInvoiceRow(f, "at_risk")),
      ...recon.attention.map((f) => toInvoiceRow(f, "attention")),
      ...recon.review.map((f) => toInvoiceRow(f, "review")),
      ...recon.unbooked.map((f) => toInvoiceRow(f, "unbooked")),
      ...recon.duplicates.map((f) => toInvoiceRow(f, "duplicate")),
      ...recon.matched.map((f) => toInvoiceRow(f, "matched")),
    ] : []

    const deadlines: CaDeadlineRow[] = (dl?.items ?? []).map((d) => ({
      kind: d.kind, title: d.title, subtitle: d.subtitle, due: d.dueDate, daysLeft: d.daysLeft, amount: d.amount, urgency: d.urgency,
    }))

    const imsRows: CaImsRow[] = ims ? actionableImsItems(ims.items).map((it) => ({
      supplier: it.supplierName || it.supplierGstin || "Unknown", gstin: it.supplierGstin || "—",
      docNumber: it.docNumber || "—", date: it.docDate || "—", tax: Math.round(it.tax || 0),
      section: it.section, deadline: it.deadline ?? null, pastCutoff: !!it.pastCutoff,
    })) : []

    const register: CaRegisterRow[] = (credit?.invoices ?? []).map((i) => ({
      supplier: i.supplierName || i.supplierGstin || "Unknown", gstin: i.supplierGstin || "—",
      invoiceNo: i.invoiceNo || "—", date: i.invoiceDate || "—", period: i.periodLabel || "",
      taxable: Math.round(i.taxable || 0), tax: Math.round(i.totalTax || 0), itcAvailable: !!i.itcAvailable,
    }))

    // 2. Vendors — who's causing the exceptions.
    const VENDOR_STATUS_LABEL: Record<string, string> = { at_risk: "At risk", blocked: "Blocked 17(5)", unbooked_only: "Unbooked only", ok: "Reconciled" }
    const vendors: CaVendorRow[] = (vendorsView?.vendors ?? []).map((v) => ({
      name: v.name, gstin: v.gstin || "—", invoices: v.invoiceCount, totalTax: Math.round(v.totalTax),
      atRiskTax: Math.round(v.atRiskTax), blockedTax: Math.round(v.blockedTax),
      unbooked: v.unbookedCount, matched: v.matchedCount,
      status: v.status, statusLabel: VENDOR_STATUS_LABEL[v.status] ?? v.status, lastActivity: v.lastActivity || "—",
    }))

    // 3. ITC Summary — the claim ledger, one line per bucket (reads top→bottom like a P&L).
    const gross = Math.round(verdict?.breakdown.grossAvailable ?? 0)
    const blocked = Math.round(verdict?.breakdown.blockedInPortal ?? 0)
    const flaggedUnavail = Math.round(verdict?.breakdown.itcUnavailable ?? 0)
    const eligibleAmt = Math.round(verdict?.eligible ?? 0)
    const itcSummary: CaItcRow[] = []
    if (verdict || unclaimed) {
      itcSummary.push({ category: "Available in 2B / 2A", amount: gross, count: null, note: "Gross input credit reflected on the portal.", tone: "neutral" })
      if (blocked > 0) itcSummary.push({ category: "Less: Blocked — Section 17(5)", amount: -blocked, count: null, note: "Ineligible by law (motor vehicles, personal use, etc.).", tone: "blocked" })
      itcSummary.push({ category: "Eligible to claim", amount: eligibleAmt, count: null, note: "Net of 17(5) and reversals — the honest claimable figure.", tone: "claimable" })
      for (const b of unclaimed?.buckets ?? []) itcSummary.push({ category: b.label, amount: Math.round(b.amount), count: b.count, note: b.detail, tone: "recoverable" })
      if (unclaimed?.atRisk) itcSummary.push({ category: unclaimed.atRisk.label, amount: Math.round(unclaimed.atRisk.amount), count: unclaimed.atRisk.count, note: unclaimed.atRisk.detail, tone: "at_risk" })
      if ((unclaimed?.lost ?? 0) > 0) itcSummary.push({ category: "Lost / time-barred", amount: Math.round(unclaimed?.lost ?? 0), count: null, note: "Past the Section 16(4) deadline — no longer claimable.", tone: "lost" })
      if (flaggedUnavail > 0) itcSummary.push({ category: "GSTN-flagged ineligible", amount: flaggedUnavail, count: null, note: "Marked ineligible by the portal (informational).", tone: "neutral" })
    }

    // 5. Purchase Register — the taxpayer's own books (every captured purchase bill).
    const purchaseRegister: CaPurchaseRow[] = (docs ?? [])
      .filter((d) => d.extraction && d.extraction.direction !== "sales")
      .map((d) => {
        const e = d.extraction!
        const tax = Math.round((e.cgst_amount ?? 0) + (e.sgst_amount ?? 0) + (e.igst_amount ?? 0) + (e.cess_amount ?? 0))
        return {
          vendor: e.vendor_name || d.original_filename || "—", gstin: e.vendor_gstin || "—",
          invoiceNo: e.invoice_number || "—", date: e.invoice_date || "—", docType: e.document_type || "invoice",
          taxable: Math.round(e.taxable_amount ?? 0), tax,
          itcScenario: e.itc_scenario || (e.itc_blocked ? "blocked" : "claimable"), itcAmount: Math.round(e.itc_amount ?? 0),
        }
      })

    // 8. Documents — reference: every source file on record (uploaded bills + sales docs).
    const documents: CaDocumentRow[] = (docs ?? []).map((d) => {
      const e = d.extraction
      const dir = e?.direction ?? "unknown"
      const party = dir === "sales" ? e?.buyer_name || "—" : e?.vendor_name || "—"
      return {
        fileName: d.original_filename || "(unnamed)", docType: e?.document_type || "—", direction: dir, party,
        invoiceNo: e?.invoice_number || "—", date: e?.invoice_date || "—", amount: Math.round(e?.total_amount ?? 0),
        source: d.source || "—", status: e?.status || "pending", uploaded: d.created_at ? d.created_at.slice(0, 10) : "—",
      }
    })

    // 9. Output Invoices — the client's output tax invoices (GSTR-1 outward B2B).
    const salesInvoices: CaSalesRow[] = (salesRaw ?? []).map((s) => ({
      buyerGstin: s.buyerGstin || "—", invoiceNo: s.invoiceNo || "—", date: s.invoiceDate || "—",
      period: s.periodLabel || "", placeOfSupply: s.placeOfSupply || "—",
      taxable: Math.round(s.taxable), igst: Math.round(s.igst), cgst: Math.round(s.cgst), sgst: Math.round(s.sgst),
      tax: Math.round(s.totalTax), invoiceValue: Math.round(s.invoiceValue),
    }))

    // 4. Returns (My GST) — per-period GSTR-1 / 3B / 2B filing status + amounts.
    const returns: CaReturnRow[] = (gstReturns?.months ?? []).map((m) => ({
      period: m.label, fy: m.fy,
      gstr1Filed: !!m.sales?.filed, outwardTaxable: Math.round(m.sales?.taxable ?? 0), outputTax: Math.round(m.sales?.tax ?? 0),
      gstr3bFiled: !!m.return3b?.filed, claimedItc: Math.round(m.return3b?.claimedItc ?? 0),
      itcAvailable: Math.round(m.purchases?.itcAvailable ?? 0), docs: m.purchases?.docs ?? 0,
    }))

    // 6. 2A Live — current-window GSTR-2A supplier rollup.
    const live2a: Ca2aRow[] = (live?.suppliers ?? []).map((s) => ({
      supplier: s.name || s.gstin || "Unknown", gstin: s.gstin || "—", invoices: s.invoiceCount,
      taxable: Math.round(s.taxable), tax: Math.round(s.tax), lastFiled: s.lastFiled || "—",
    }))

    return {
      client: { id: userId, name: (user?.name as string) || gstin || "Client", gstin: gstin || "—", state: stateFromGstin(gstin) },
      summary: {
        claimable: Math.round(verdict?.eligible ?? 0),
        atRisk: Math.round(verdict?.atRiskOutside ?? 0),
        unclaimed: Math.round(verdict?.recoverableNow ?? 0),
        matched: recon?.summary.matched ?? 0,
        needsAttention: recon?.summary.needsAttention ?? 0,
        review: recon?.summary.review ?? 0,
        unbooked: recon?.summary.unbooked ?? 0,
        reconciledPct: recon?.summary.reconciledPct ?? 0,
        nextDeadline: verdict?.nearestDeadline?.label ?? "—",
        nextDeadlineDays: verdict?.nearestDeadline?.daysLeft ?? 999,
      },
      rows,
      vendors,
      itcSummary,
      returns,
      register,
      live2a,
      purchaseRegister,
      ims: imsRows,
      deadlines,
      documents,
      salesInvoices,
      lastRun: recon?.lastRun ?? null,
    }
  } catch (e) {
    if (isMissingTable(e)) return null
    console.error("[ca/portal] buildWorkspaceDetail failed:", e instanceof Error ? e.message : e)
    return null
  }
}

/**
 * One linked client's full workspace for the CA drill-through.
 * AUTHORIZATION: returns null unless caUserId has an ACTIVE link to clientUserId —
 * a CA can only ever open their own clients. caUserId MUST come from the session.
 */
export async function getCaClientDetail(caUserId: string, clientUserId: string): Promise<CaClientDetail | null> {
  const supabase = createServerClient()
  try {
    const { data: link, error } = await supabase
      .from("ca_client_links").select("id")
      .eq("ca_user_id", caUserId).eq("client_user_id", clientUserId).eq("status", "active").maybeSingle()
    if (error) { if (isMissingTable(error)) return null; throw error }
    if (!link) return null   // not this CA's client → 403/404
  } catch (e) {
    if (isMissingTable(e)) return null
    console.error("[ca/portal] getCaClientDetail auth failed:", e instanceof Error ? e.message : e)
    return null
  }
  return buildWorkspaceDetail(clientUserId)
}

/** The signed-in business owner's OWN 9-sheet workspace — the "Switch to Excel
 *  view" surface. No CA link: the caller is viewing their own data (gate on session). */
export async function getOwnerWorkspace(userId: string): Promise<CaClientDetail | null> {
  return buildWorkspaceDetail(userId)
}
