// "All unclaimed ITC, one place." Aggregates every flavour of recoverable input
// credit across the stores we already have — WITHOUT double-counting:
//
//   A. In your 2B, not yet claimed in 3B   (credit-history "at risk", 16(4) live)
//   B. Supplier-filed, not yet in your 2B  (IMS no-action past cut-off whose period's
//                                           2B isn't generated — e.g. a 3B backlog)
//   C. Vendor hasn't filed                 (recon at-risk: bills in books, missing in 2B/2A)
//
// A and B are disjoint (B only counts periods with NO generated 2B, so it can't
// overlap A which lives inside generated 2B), and both feed "Recoverable now".
// C is NOT recoverable yet (the credit doesn't exist until the vendor files), so it
// sits OUTSIDE the headline as a distinct at-risk sub-row.

import { getCreditHistory } from "@/lib/gst/credit-history"
import { getImsInbox } from "@/lib/gst/ims"
import { getReconciliation } from "@/lib/gst/reconcile"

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
}

export interface UnclaimedItc {
  /** Sum of the actionable buckets (A + B) — the "Recoverable now" headline. */
  totalClaimable: number
  /** A + B only — these rows sum to totalClaimable. */
  buckets: UnclaimedBucket[]
  /** C — vendor hasn't filed (recon at-risk). NOT in totalClaimable; rendered as a
   *  distinct at-risk sub-row. null when the reconciliation engine has no data yet. */
  atRisk: UnclaimedBucket | null
  lost: number
  asOf: string | null
  /** True when bucket A (and so totalClaimable) is an ESTIMATE — inherited from
   *  credit-history: for filed months the claimed side is the full 3B Table-4 net
   *  (incl. imports/ISD/RCM), so the gap is approximate. Consumers must label the
   *  figure "≈ / estimate", not exact. */
  approx: boolean
}

export async function getUnclaimedItc(userId: string): Promise<UnclaimedItc> {
  const [history, ims, recon] = await Promise.all([
    getCreditHistory(userId),
    getImsInbox(userId),
    // Defensive: reconciliation_results may not be populated/migrated yet → at-risk 0.
    getReconciliation(userId).catch(() => null),
  ])

  // A — available in 2B but not claimed in 3B (still within 16(4)).
  const inBnotClaimed = r2(history.totals.atRisk)
  const aCount = history.months.filter((m) => m.atRisk > 0).length

  // B — supplier filed but not yet in your 2B. ONE definition shared with IMS: the
  // "past cut-off, no 2B generated" bucket (no_action AND !settledIn2b AND pastCutoff).
  const bAmount = r2(ims.counts.pastCutoffTax ?? 0)
  const bCount = ims.counts.pastCutoffCount ?? 0

  // A + B — these feed the "Recoverable now" headline and MUST sum to it.
  const buckets: UnclaimedBucket[] = [
    {
      key: "pending_3b",
      label: "In your 2B — not yet claimed",
      amount: inBnotClaimed,
      count: aCount,
      detail: "Available in your GSTR-2B but not yet taken in GSTR-3B. Claim it before the Section 16(4) deadline."
        + (history.approx ? " Estimate — compares your 2B against your filed 3B Table 4, which also carries imports/RCM." : ""),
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
  ]

  // C — vendor hasn't filed. NOT recoverable yet (the credit doesn't exist until the
  // vendor files), so it sits OUTSIDE "Recoverable now" as a distinct at-risk sub-row.
  const atRiskTax = r2(recon?.summary.atRiskTax ?? 0)
  const atRiskCount = recon?.summary.atRisk ?? 0
  const atRisk: UnclaimedBucket | null = atRiskCount > 0 ? {
    key: "vendor_unfiled",
    label: "At risk — vendor hasn't filed (not in recoverable total)",
    amount: atRiskTax,
    count: atRiskCount,
    detail: "Bills you forwarded with no matching invoice in your 2B/2A — the vendor hasn't filed. Chase them before the deadline or this credit won't reach you.",
    cta: "See Reconciliation",
    tone: "gray",
  } : null

  return {
    totalClaimable: r2(inBnotClaimed + bAmount),
    buckets,
    atRisk,
    lost: r2(history.totals.lost),
    asOf: history.lastSynced,
    approx: history.approx,
  }
}
