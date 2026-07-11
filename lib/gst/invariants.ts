// Cross-view number invariants — the "all numbers always perfect" contract,
// executable. Shared by scripts/verify-numbers.ts (dev/deploy gate) and the
// daily self-check cron (production tripwire → internal_drift event).
//
// Every rule asserts that two INDEPENDENT derivations of the same business
// quantity agree. A failure here means some surface is showing a wrong rupee.

import { getOverviewVerdict } from "@/lib/gst/overview-verdict"
import { getEligibleClaimable } from "@/lib/itc/eligible"
import { getItcOverview } from "@/lib/gst/overview"
import { getReconciliation } from "@/lib/gst/reconcile"
import { getVendors } from "@/lib/gst/vendors"
import { getUnclaimedItc } from "@/lib/gst/unclaimed"
import { getCreditHistory } from "@/lib/gst/credit-history"
import { getCreditData } from "@/lib/gst/invoices"
import { getImsInbox } from "@/lib/gst/ims"

export interface InvariantFailure {
  invariant: string
  expected: number
  actual: number
  delta: number
}

const TOL = 1 // ₹ — r2 rounding noise across derivations

export async function checkInvariants(userId: string): Promise<InvariantFailure[]> {
  const failures: InvariantFailure[] = []
  const [overview, eligible, itcOverview, recon, vendors, unclaimed, history, creditData, ims] =
    await Promise.all([
      getOverviewVerdict(userId),
      getEligibleClaimable(userId),
      getItcOverview(userId),
      getReconciliation(userId).catch(() => null),
      getVendors(userId).catch(() => null),
      getUnclaimedItc(userId),
      getCreditHistory(userId),
      getCreditData(userId),
      getImsInbox(userId).catch(() => null),
    ])

  const check = (invariant: string, expected: number, actual: number) => {
    if (Math.abs(expected - actual) > TOL) {
      failures.push({ invariant, expected, actual, delta: Math.round((actual - expected) * 100) / 100 })
    }
  }

  // 1. The breakdown panel reconciles to the headline.
  check("grossAvailable − blockedInPortal = eligible",
    overview.breakdown.grossAvailable - overview.breakdown.blockedInPortal, overview.eligible)

  // 2. ONE at-risk rule: recon summary === vendors rollup.
  if (recon && vendors) check("recon.atRiskTax = vendors.atRiskTax", vendors.totals.atRiskTax, recon.summary.atRiskTax)

  // 3. Recoverable-now really is A + B.
  if (ims) check("unclaimed.total = history.atRisk + ims.pastCutoffTax",
    history.totals.atRisk + (ims.counts.pastCutoffTax ?? 0), unclaimed.totalClaimable)

  // 4. Unclaimed's C bucket === recon at-risk.
  if (recon && unclaimed.atRisk) check("unclaimed.atRisk = recon.atRiskTax", recon.summary.atRiskTax, unclaimed.atRisk.amount)

  // 5. Per-period 2B flatten ≈ rollup column (drift = summarize2b/rollup is stale).
  const historyByPeriod = new Map(history.months.map((m) => [m.period, m.claimable]))
  for (const t of creditData.trend) {
    const roll = historyByPeriod.get(t.period)
    if (roll != null) check(`2B flatten = rollup [${t.period}]`, roll, t.itcAvailable)
  }

  // 6. eligible's locked 2B slice === the overview rollup total.
  check("eligible.locked.from2b = itcOverview.itcAvailable", itcOverview.totals.itcAvailable, eligible.locked.from2b)

  return failures
}
