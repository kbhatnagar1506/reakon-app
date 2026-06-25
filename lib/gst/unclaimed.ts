// "All unclaimed ITC, one place." Aggregates every flavour of recoverable input
// credit across the stores we already have — WITHOUT double-counting:
//
//   A. In your 2B, not yet claimed in 3B   (credit-history "at risk", 16(4) live)
//   B. Supplier-filed, not yet in your 2B  (IMS no-action/pending for periods whose
//                                           2B isn't generated — e.g. a 3B backlog)
//   C. Vendor hasn't filed                 (bills in books, missing in 2B/2A)
//                                           — ⚠ NEEDS the reconciliation engine
//
// A and B are disjoint (B only counts periods with NO generated 2B, so it can't
// overlap A which lives inside generated 2B). C stays a labelled placeholder until
// register↔2B reconciliation lands.

import { getCreditHistory } from "@/lib/gst/credit-history"
import { getImsInbox } from "@/lib/gst/ims"
import { getReconciliation } from "@/lib/gst/reconcile"
import { createServerClient } from "@/lib/supabase/server"

function r2(n: number): number { return Math.round(n * 100) / 100 }

export type BucketTone = "amber" | "blue" | "gray"

export interface UnclaimedBucket {
  key: "pending_3b" | "awaiting_ims" | "vendor_unfiled"
  label: string
  amount: number
  count: number | null
  detail: string
  cta: string
  tone: BucketTone
  needsRecon?: boolean
}

export interface UnclaimedItc {
  /** Sum of the actionable buckets (A + B). Excludes lost + the recon placeholder. */
  totalClaimable: number
  buckets: UnclaimedBucket[]
  lost: number
  asOf: string | null
}

export async function getUnclaimedItc(userId: string): Promise<UnclaimedItc> {
  const supabase = createServerClient()
  const [history, ims, { data: twob }, recon] = await Promise.all([
    getCreditHistory(userId),
    getImsInbox(userId),
    supabase.from("gstr2b_snapshots").select("rtnprd").eq("user_id", userId).eq("is_current", true).eq("status", "ready"),
    // Defensive: reconciliation_results may not be populated/migrated yet → at-risk 0.
    getReconciliation(userId).catch(() => null),
  ])
  const twobPeriods = new Set((twob ?? []).map((r) => r.rtnprd as string))

  // A — available in 2B but not claimed in 3B (still within 16(4)).
  const inBnotClaimed = r2(history.totals.atRisk)
  const aCount = history.months.filter((m) => m.atRisk > 0).length

  // B — supplier filed (IMS no-action/pending) for periods with NO generated 2B yet.
  let bAmount = 0, bCount = 0
  for (const it of ims.items) {
    const actionable = it.portalStatus === "no_action" || it.portalStatus === "pending"
    if (actionable && !twobPeriods.has(it.sourceRtnprd ?? "")) {
      bAmount += it.tax
      bCount++
    }
  }
  bAmount = r2(bAmount)

  const buckets: UnclaimedBucket[] = [
    {
      key: "pending_3b",
      label: "In your 2B — not yet claimed",
      amount: inBnotClaimed,
      count: aCount,
      detail: "Available in your GSTR-2B but not yet taken in GSTR-3B. Claim it before the Section 16(4) deadline.",
      cta: "Claim in your 3B",
      tone: "amber",
    },
    {
      key: "awaiting_ims",
      label: "Supplier-filed — not yet in your 2B",
      amount: bAmount,
      count: bCount,
      detail: "Your vendors filed these, but they haven't entered your 2B yet — usually because your GSTR-3B (and so your 2B) is pending. Act in IMS and clear the 3B backlog to pull them in.",
      cta: "Review in IMS",
      tone: "blue",
    },
    {
      key: "vendor_unfiled",
      label: "Vendor hasn't filed — at risk",
      amount: r2(recon?.summary.atRiskTax ?? 0),
      count: recon?.summary.atRisk ?? 0,
      detail: "Bills you forwarded with no matching invoice in your 2B/2A — the vendor hasn't filed. Chase them before the deadline or this credit won't reach you.",
      cta: "See Reconciliation",
      tone: (recon?.summary.atRisk ?? 0) > 0 ? "amber" : "gray",
    },
  ]

  return {
    totalClaimable: r2(inBnotClaimed + bAmount),
    buckets,
    lost: r2(history.totals.lost),
    asOf: history.lastSynced,
  }
}
