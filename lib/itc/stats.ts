// Aggregates over the persisted ITC verdicts (document_extractions.itc_*).
// These power the follow-up value hooks and the replies that fulfil them.
// All reads go through the service-role client; sums are done in JS (a user's
// monthly bill volume is small enough that pulling itc_amount is cheap).
//
// Every query filters out soft-deleted bills. The PARENT `documents.deleted_at`
// is the single source of truth (via a `documents!inner(deleted_at)` join +
// `documents.deleted_at IS NULL`), because the extraction's own deleted_at can
// diverge from the parent; the extraction's own `deleted_at IS NULL` is kept as
// a belt-and-braces filter. A soft-deleted document (removed by the user in the
// Documents UI) must not keep contributing to ITC tallies.

import { createServerClient } from "@/lib/supabase/server"

/** Start of the current calendar month in IST, as an ISO timestamp. */
function istMonthStartIso(): string {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
  const nowIst = new Date(Date.now() + IST_OFFSET_MS)
  // First day of this IST month at 00:00 IST, expressed back in UTC.
  const utcMs = Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), 1, 0, 0, 0) - IST_OFFSET_MS
  return new Date(utcMs).toISOString()
}

/** Start of "today" in IST, as an ISO timestamp. */
function istDayStartIso(): string {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
  const nowIst = new Date(Date.now() + IST_OFFSET_MS)
  const utcMs = Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate(), 0, 0, 0) - IST_OFFSET_MS
  return new Date(utcMs).toISOString()
}

export interface Tally {
  total: number
  count: number
}

function sumAmount(rows: { itc_amount: number | null }[] | null): Tally {
  const list = rows ?? []
  const total = list.reduce((s, r) => s + (Number(r.itc_amount) || 0), 0)
  return { total, count: list.length }
}

/** ITC that looks claimable (no legal block) this month. */
export async function monthlyClaimableItc(userId: string): Promise<Tally> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("document_extractions")
    .select("itc_amount, documents!inner(deleted_at)")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)
    .eq("itc_scenario", "claimable_pending_connector")
    .gte("created_at", istMonthStartIso())
  return sumAmount(data)
}

/** GST on blocked (s.17(5)) purchases this month — useful for the CA at filing. */
export async function monthlyBlockedTally(userId: string): Promise<Tally> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("document_extractions")
    .select("itc_amount, documents!inner(deleted_at)")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)
    .eq("itc_blocked", true)
    .gte("created_at", istMonthStartIso())
  return sumAmount(data)
}

/** How many bills the user has sent today (any processed document). */
export async function billCountToday(userId: string): Promise<number> {
  const supabase = createServerClient()
  const { count } = await supabase
    .from("document_extractions")
    .select("*, documents!inner(deleted_at)", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)
    .eq("status", "done")
    .gte("created_at", istDayStartIso())
  return count ?? 0
}

/** Claimable ITC and bill count for one vendor (all-time), for the recurring-vendor hook. */
export async function vendorRunningTotal(userId: string, vendorName: string): Promise<Tally> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("document_extractions")
    .select("itc_amount, documents!inner(deleted_at)")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)
    .eq("itc_scenario", "claimable_pending_connector")
    .ilike("vendor_name", vendorName)
  return sumAmount(data)
}

/** Count of this user's bills from one vendor (all-time), regardless of verdict. */
export async function vendorBillCount(userId: string, vendorName: string): Promise<number> {
  const supabase = createServerClient()
  const { count } = await supabase
    .from("document_extractions")
    .select("*, documents!inner(deleted_at)", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)
    .eq("status", "done")
    .ilike("vendor_name", vendorName)
  return count ?? 0
}

/** How many bills the user has sent this month (any processed document). */
export async function billCountThisMonth(userId: string): Promise<number> {
  const supabase = createServerClient()
  const { count } = await supabase
    .from("document_extractions")
    .select("*, documents!inner(deleted_at)", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)
    .eq("status", "done")
    .gte("created_at", istMonthStartIso())
  return count ?? 0
}

export interface MonthlySnapshot {
  claimable: Tally
  blocked: Tally
  flagged: number
  bills: number
}

/** Compact month-to-date picture, for grounding analytical follow-ups in Q&A. */
export async function monthlySnapshot(userId: string): Promise<MonthlySnapshot> {
  const [claimable, blocked, flagged, bills] = await Promise.all([
    monthlyClaimableItc(userId),
    monthlyBlockedTally(userId),
    monthlyFlaggedCount(userId),
    billCountThisMonth(userId),
  ])
  return { claimable, blocked, flagged, bills }
}

/** Bills flagged for review (invalid/cancelled GSTIN) this month. */
export async function monthlyFlaggedCount(userId: string): Promise<number> {
  const supabase = createServerClient()
  const { count } = await supabase
    .from("document_extractions")
    .select("*, documents!inner(deleted_at)", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)
    .eq("flagged_for_review", true)
    .gte("created_at", istMonthStartIso())
  return count ?? 0
}

export interface BlockedRow {
  vendor: string | null
  amount: number | null
  category: string | null
}

/** This month's blocked purchases (vendor + amount + category) for the CA list. */
export async function monthlyBlockedList(userId: string, limit = 8): Promise<BlockedRow[]> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("document_extractions")
    .select("vendor_name, itc_amount, blocked_category, documents!inner(deleted_at)")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)
    .eq("itc_blocked", true)
    .gte("created_at", istMonthStartIso())
    .order("itc_amount", { ascending: false })
    .limit(limit)
  return (data ?? []).map((r) => ({
    vendor: (r.vendor_name as string) ?? null,
    amount: r.itc_amount === null ? null : Number(r.itc_amount),
    category: (r.blocked_category as string) ?? null,
  }))
}
