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
import { getImsInbox, actionableImsItems } from "@/lib/gst/ims"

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
  // value must be ≤ upper (a bound, not an equality — e.g. claimed ≤ claimable).
  const checkLte = (invariant: string, upper: number, value: number) => {
    if (value - upper > TOL) failures.push({ invariant, expected: upper, actual: value, delta: Math.round((value - upper) * 100) / 100 })
  }
  // exact integer equality (counts — TOL would mask an off-by-one).
  const checkExact = (invariant: string, expected: number, actual: number) => {
    if (expected !== actual) failures.push({ invariant, expected, actual, delta: actual - expected })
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

  // ── Audit-remediation invariants (the cross-page rules the July-2026 audit found violated) ──

  // 7. Claimed (12-mo) never exceeds Claimable (12-mo hero). The ITC page used to
  //    show "Claimed ₹2.81L > Claimable ₹2.16L" by mixing a 20-mo and a 12-mo figure.
  checkLte("currentClaimed ≤ claimable(12mo)", creditData.kpis.totalItc, history.currentClaimed)

  // 8. Overview "matched a bill to X" === the reconcile engine's matched credit (was a
  //    fabricated eligible−unbooked residual, ~25× the real figure).
  if (recon) check("overview.confirmedSlice = recon matched credit",
    recon.matched.reduce((s, f) => s + f.taxAmount, 0), overview.confirmedSlice)

  // 9. The IMS "act now" set === the inbox's own no-action bucket (no past-cutoff leak
  //    inflating the count / WhatsApp urgency).
  if (ims) checkExact("actionableImsItems = counts.noAction", ims.counts.noAction, actionableImsItems(ims.items).length)

  // 10. Every "Matched — but check these" item genuinely has a portal match (blocked/
  //     expired no-match findings must live in the separate "Not claimable" bucket).
  if (recon) checkExact("attention items all have a portal match",
    recon.attention.length, recon.attention.filter((f) => f.matched != null).length)

  return failures
}
