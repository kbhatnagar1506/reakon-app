// Net-eligible ITC ("what you can actually, legally claim") — the honest version
// of the dashboard's "Claimable" headline.
//
// The gross "Claimable" the overview shows is just Σ 2B itc_available, which
// OVERSTATES what you may claim: it ignores 17(5)-blocked credit sitting in your
// 2B and the 180-day non-payment reversal. It also mis-sources the open month —
// for the CURRENT month no 2B exists yet (it locks ~14th of next month), so the
// claimable picture there comes from the live 2A minus anything you rejected in IMS.
//
//   eligible = Σ locked months (2B itc_available)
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
  /** Locked past months — Σ 2B itc_available (windowed). */
  locked: { available: number }
  /** Current open month — derived from live 2A, less IMS rejections (no 2B yet). */
  current: { source2a: number; imsRejected: number; net: number; period: string | null }
  /** What was taken OUT of the gross figure, with reasons. */
  reductions: { blockedInPortal: number; blockedCount: number; reversal180: number }
  /** In your 2B but no bill captured by us — kept claimable (visibility gap), flagged. */
  flagged: { unbookedInWindow: number }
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

  const [overview, ims, blocked, unbooked, cur2a] = await Promise.all([
    getItcOverview(userId),
    getImsInbox(userId).catch(() => null),
    blockedInPortal(supabase, userId, blockedPeriods),
    unbookedInWindow(supabase, userId, win),
    curPeriod
      ? supabase
          .from("gstr2a_snapshots")
          .select("total_tax")
          .eq("user_id", userId)
          .eq("retperiod", curPeriod)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const lockedAvailable = r2(overview.totals.itcAvailable)

  // Current open month: live 2A supplier-filed tax, less anything rejected in IMS
  // (a rejected invoice never makes it into your 2B).
  const source2a = r2(Number((cur2a as { data: { total_tax?: number } | null }).data?.total_tax ?? 0))
  // Positive-tax docs only: a rejected CREDIT NOTE carries negative tax, but the
  // 2A base here is b2b-only (no CN was ever in source2a), so netting a negative
  // would wrongly INCREASE eligible instead of deducting.
  const imsRejected = r2(
    (ims?.items ?? [])
      .filter((it) => it.sourceRtnprd === curPeriod && it.portalStatus === "rejected")
      .reduce((s, it) => s + Math.max(0, Number(it.tax) || 0), 0),
  )
  const currentNet = Math.max(0, r2(source2a - imsRejected))

  const eligible = Math.max(0, r2(lockedAvailable + currentNet - blocked.tax))

  return {
    eligible,
    locked: { available: lockedAvailable },
    current: { source2a, imsRejected, net: currentNet, period: curPeriod },
    reductions: { blockedInPortal: blocked.tax, blockedCount: blocked.count, reversal180: 0 },
    flagged: { unbookedInWindow: unbooked },
  }
}
