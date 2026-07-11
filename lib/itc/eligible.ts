// Net-eligible ITC ("what you can actually, legally claim") — the honest version
// of the dashboard's "Claimable" headline.
//
// The gross "Claimable" the overview shows is just Σ 2B itc_available, which
// OVERSTATES what you may claim: it ignores 17(5)-blocked credit sitting in your
// 2B and the 180-day non-payment reversal. It also mis-sources the open month —
// for the CURRENT month no 2B exists yet (it locks ~14th of next month), so the
// claimable picture there comes from the live 2A minus anything you rejected in IMS.
//
//   eligible = Σ locked months (2B itc_available, + a 2A fallback for a completed
//              month whose 2B hasn't generated yet — the ~1st–14th gap)
//            + current open month (2A live total_tax − IMS-rejected)
//            − 17(5)-blocked credit that has a real portal match
//            − 180-day reversals            ← Phase 2 (needs payment tracking)
//
// cdnr (credit notes) are already netted into the stored 2B itc_available by
// summarize2b after a re-sync, so they are NOT subtracted again here.

import { createServerClient } from "@/lib/supabase/server"
import { getItcOverview } from "@/lib/gst/overview"
import { current2aPeriods } from "@/lib/gst/sync2a"
import { getImsInbox } from "@/lib/gst/ims"
import { get180DayWatch } from "@/lib/gst/reversal"
import { windowPeriods } from "@/lib/gst/window"

function r2(n: number): number {
  return Math.round(n * 100) / 100
}

// Reconciliation states where the bill has a genuine portal (2B/2A) counterpart.
// Only blocked credit that is ALSO in the portal reduces the claimable total —
// a blocked bill with no portal match isn't counted in itc_available to begin with.
const MATCHED_IN_PORTAL = ["matched_exact", "matched_fuzzy", "matched_ai", "value_mismatch"]

export interface EligibleClaimable {
  /** The honest headline: what you can legally claim, net of blocked + reversals. */
  eligible: number
  /** Locked past months. `available` = 2B itc_available (windowed) + a 2A fallback
   *  for completed months whose 2B hasn't generated yet (~1st–14th each month). */
  locked: { available: number; from2b: number; from2aFallback: number }
  /** Current open month — derived from live 2A, less IMS rejections (no 2B yet). */
  current: { source2a: number; imsRejected: number; net: number; period: string | null }
  /** What was taken OUT of the gross figure, with reasons. `reversal180` stays 0
   *  until payment tracking lands (Phase 2) — nothing is deducted yet. */
  reductions: { blockedInPortal: number; blockedCount: number; reversal180: number }
  /** In your 2B but no bill captured by us — kept claimable (visibility gap), flagged. */
  flagged: {
    unbookedInWindow: number
    /** INFORMATIONAL: ITC on bills near/past their 180-day payment deadline (the
     *  reversal watch). NOT yet deducted from `eligible` — copy must say "not yet
     *  deducted" so the headline and the deadlines page tell one story. */
    reversal180AtRisk: number
  }
}

/** GST on 17(5)-blocked bills that have a real portal match (so they sit in your 2B). */
async function blockedInPortal(
  supabase: ReturnType<typeof createServerClient>,
  userId: string,
  periods: string[],
): Promise<{ tax: number; count: number }> {
  const { data: rr } = await supabase
    .from("reconciliation_results")
    .select("bill_id, matched_period")
    .eq("user_id", userId)
    // CURRENT run only — results now retain superseded history rows.
    .eq("is_current", true)
    .in("state", MATCHED_IN_PORTAL)
    .not("bill_id", "is", null)

  const allow = new Set(periods)
  const billIds = (rr ?? [])
    .filter((r) => !r.matched_period || allow.has(r.matched_period as string))
    .map((r) => r.bill_id as string)
  if (!billIds.length) return { tax: 0, count: 0 }

  // Parent-document soft-delete is the source of truth (mirrors lib/itc/stats.ts).
  const { data: blk } = await supabase
    .from("document_extractions")
    .select("itc_amount, documents!inner(deleted_at)")
    .in("id", billIds)
    .eq("itc_blocked", true)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)

  const tax = (blk ?? []).reduce((s, b) => s + (Number(b.itc_amount) || 0), 0)
  return { tax: r2(tax), count: blk?.length ?? 0 }
}

/** Portal credit (in 2B) with no bill captured on our side — kept claimable, flagged. */
async function unbookedInWindow(
  supabase: ReturnType<typeof createServerClient>,
  userId: string,
  periods: string[],
): Promise<number> {
  const { data } = await supabase
    .from("reconciliation_results")
    .select("tax_amount, matched_period")
    .eq("user_id", userId)
    // CURRENT run only — results now retain superseded history rows.
    .eq("is_current", true)
    .eq("state", "unbooked")

  const allow = new Set(periods)
  const tax = (data ?? [])
    .filter((r) => !r.matched_period || allow.has(r.matched_period as string))
    .reduce((s, r) => s + (Number(r.tax_amount) || 0), 0)
  return r2(tax)
}

export async function getEligibleClaimable(userId: string): Promise<EligibleClaimable> {
  const supabase = createServerClient()
  const win = windowPeriods()
  const curPeriod = current2aPeriods()[0] ?? null
  // Blocked credit can sit in either a locked 2B month or the current 2A month.
  const blockedPeriods = curPeriod ? [...win, curPeriod] : win
  // 2A for every window month + the current month — used both for the current
  // open month and as a fallback for completed months whose 2B hasn't generated.
  const twoaPeriods = curPeriod ? [...win, curPeriod] : win

  const [overview, ims, blocked, unbooked, { data: twoaRows }, reversalWatch] = await Promise.all([
    getItcOverview(userId),
    getImsInbox(userId).catch(() => null),
    blockedInPortal(supabase, userId, blockedPeriods),
    unbookedInWindow(supabase, userId, win),
    supabase.from("gstr2a_snapshots").select("retperiod, total_tax").eq("user_id", userId).in("retperiod", twoaPeriods),
    get180DayWatch(userId).catch(() => null),
  ])

  const twoaByPeriod = new Map<string, number>()
  for (const r of twoaRows ?? []) twoaByPeriod.set(r.retperiod as string, Number(r.total_tax ?? 0))

  // IMS rejections per source period. Positive-tax docs only: a rejected CREDIT
  // NOTE carries negative tax, but the 2A base is b2b-only (no CN was ever in it),
  // so netting a negative would wrongly INCREASE the figure instead of reducing it.
  const imsRejByPeriod = new Map<string, number>()
  for (const it of ims?.items ?? []) {
    if (it.portalStatus === "rejected" && it.sourceRtnprd) {
      imsRejByPeriod.set(it.sourceRtnprd, (imsRejByPeriod.get(it.sourceRtnprd) ?? 0) + Math.max(0, Number(it.tax) || 0))
    }
  }

  // Locked = Σ 2B itc_available for completed months that HAVE a generated 2B …
  const from2b = r2(overview.totals.itcAvailable)
  const readySet = new Set(overview.periods.map((p) => p.rtnprd))
  // … PLUS a 2A fallback for completed window months whose 2B hasn't generated yet.
  // The just-completed month is in the window from the 1st, but its 2B only locks
  // ~14th; without this its supplier-filed credit vanished from the headline for
  // the first ~2 weeks of every month. Use that month's live 2A, less its IMS
  // rejections (a rejected invoice never enters the eventual 2B).
  let from2aFallback = 0
  for (const p of win) {
    if (readySet.has(p)) continue
    const twoa = twoaByPeriod.get(p) ?? 0
    if (twoa <= 0) continue
    from2aFallback = r2(from2aFallback + Math.max(0, r2(twoa - (imsRejByPeriod.get(p) ?? 0))))
  }
  const lockedAvailable = r2(from2b + from2aFallback)

  // Current open month: live 2A supplier-filed tax, less anything rejected in IMS.
  const source2a = r2(curPeriod ? (twoaByPeriod.get(curPeriod) ?? 0) : 0)
  const imsRejected = r2(curPeriod ? (imsRejByPeriod.get(curPeriod) ?? 0) : 0)
  const currentNet = Math.max(0, r2(source2a - imsRejected))

  const eligible = Math.max(0, r2(lockedAvailable + currentNet - blocked.tax))

  return {
    eligible,
    locked: { available: lockedAvailable, from2b, from2aFallback },
    current: { source2a, imsRejected, net: currentNet, period: curPeriod },
    reductions: { blockedInPortal: blocked.tax, blockedCount: blocked.count, reversal180: 0 },
    flagged: {
      unbookedInWindow: unbooked,
      reversal180AtRisk: r2(reversalWatch?.totalAtRisk ?? 0),
    },
  }
}
