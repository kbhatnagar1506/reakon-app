// Overview data aggregator — "The Covered Verdict".
//
// Composes the EXISTING dashboard read functions into the single shape the new
// owner-first Overview page needs. It does NOT re-query raw tables: every number
// here is derived from one of the eight source reads, Promise.all'd together.
//
//   getEligibleClaimable  → the honest "watching your credit" headline + unbooked gap
//   getConnectionView     → connect/expired banner state (consumed by the page)
//   getImsInbox           → IMS-stuck (past-cutoff) credit + nearest deadline
//   getVendors            → at-risk (vendor-hasn't-filed) + 17(5)-blocked breakdown
//   getFilingStatus       → 3B backlog ribbon + paused months
//   getUnclaimedItc       → "Recoverable now" + the 16(4) in-2B-not-claimed bucket
//   getItcOverview        → gross-2B breakdown + recent-period table
//   getUserDocuments      → bills-captured count for the WhatsApp spine
//
// Everything is defensive: each source may be null (caught) and we fall back to 0 /
// empty so the page never throws. The needs-you cards are BUILT here, ranked, and
// only emitted when their amount/count is non-zero.

import { getEligibleClaimable } from "@/lib/itc/eligible"
import { getConnectionView, type ConnectionView } from "@/lib/gst/auth"
import { getImsInbox } from "@/lib/gst/ims"
import { getVendors } from "@/lib/gst/vendors"
import { getFilingStatus, type FilingStatus } from "@/lib/gst/periods"
import { getUnclaimedItc } from "@/lib/gst/unclaimed"
import { getItcOverview, periodLabel } from "@/lib/gst/overview"
import { getUserDocuments } from "@/lib/documents"
import { getReconciliation } from "@/lib/gst/reconcile"
import { nov30EodIst } from "@/lib/gst/fy"
import { inr } from "@/lib/format"
import { fmtIstDate, istDaysUntil } from "@/lib/ist"

function r2(n: number): number {
  return Math.round(n * 100) / 100
}

// ── Exported types ───────────────────────────────────────────────────────────

export interface ExceptionCard {
  id: string
  tone: "info" | "success" | "warning" | "gray"
  /** lucide-react icon name. */
  icon: string
  title: string
  body: string
  ctaLabel: string
  ctaHref: string
  amount: number
}

export interface OverviewVerdict {
  /** Honest claimable headline (net of 17(5) + reversals). */
  eligible: number
  /** Credit confirmed via a forwarded bill that reconciled to the portal (the
   *  reconcile matched findings) — the slice "we've matched a bill to". */
  confirmedSlice: number
  /** In your 2B but no bill captured by us. */
  unbookedInWindow: number
  watching: {
    suppliers: number
    latestPeriodLabel: string | null
    /** Max fetched_at we could source (ISO), else null. */
    updatedAt: string | null
  }
  /** The FilingStatus backlog object verbatim, or null when caught up. */
  backlog: FilingStatus["backlog"]
  /** IMS past-cutoff tax — the ribbon cross-link figure. */
  pastCutoffTax: number
  /** Connection state, for the connect/expired banner. */
  connection: ConnectionView
  /** Ranked exception cards, only the non-zero ones. */
  needsYou: ExceptionCard[]
  needsYouCount: number
  /** unclaimed.totalClaimable (A + B). */
  recoverableNow: number
  /** True when recoverableNow is an estimate (credit-history's approx flag — the
   *  claimed side of filed months is the full 3B Table-4 net). Label with "≈". */
  recoverableIsEstimate: boolean
  /** Vendor-unfiled at risk — shown separately, NOT in recoverableNow. */
  atRiskOutside: number
  /** Top at-risk vendor name (for the at-risk card + recoverable line). */
  topVendorName: string | null
  nearestDeadline: { label: string; daysLeft: number }
  breakdown: {
    /** Available credit in 2B + current 2A (= eligible.locked.available + current.net). */
    grossAvailable: number
    /** GSTN-flagged ineligible — informational only, already excluded from grossAvailable. */
    itcUnavailable: number
    /** 17(5)-blocked credit WITH a portal match — the amount eligible actually subtracts,
     *  so grossAvailable − blockedInPortal === eligible (the panel reconciles). */
    blockedInPortal: number
  }
  periods: { label: string; docs: number; itcAvailable: number }[]
  pausedPeriods: { label: string; reason: string }[]
  billsCaptured: number
  latestPeriodLabel: string | null
  fy: string
  allClear: boolean
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** The next upcoming Section 16(4) outer limit and the FY it closes — computed from
 *  `now` so it NEVER goes stale (a hardcoded "2026-11-30"/"2025-26" silently shows
 *  "0 days left" and mislabels the FY the moment the calendar rolls past 30 Nov).
 *  30 Nov {Y} closes the FY that ended 31 Mar {Y}, i.e. FY {Y-1}-{Y}. Materialized at
 *  23:59:59 IST (18:29:59 UTC) so the window is inclusive of the 30th (matches
 *  credit-history's deadlineFor). */
function next164Deadline(now: Date): { fy: string; iso: string } {
  const y = now.getUTCFullYear()
  const deadlineYear = now.getTime() <= nov30EodIst(y).getTime() ? y : y + 1
  const fyStart = deadlineYear - 1
  return {
    fy: `${fyStart}-${String(fyStart + 1).slice(2)}`,
    iso: nov30EodIst(deadlineYear).toISOString(),
  }
}

/** "30 Nov 2026" in IST from an ISO date string. */
const humanDate = (iso: string): string => fmtIstDate(iso)

/** Whole IST-calendar days from now until an ISO date (clamped ≥ 0). */
function daysUntil(iso: string, now: Date): number {
  return Math.max(0, istDaysUntil(iso, now))
}

// ── Aggregator ───────────────────────────────────────────────────────────────

export async function getOverviewVerdict(userId: string): Promise<OverviewVerdict> {
  const now = new Date()

  // Compose the existing reads. Each source is defensive — a thrown/absent source
  // falls back to a null we handle below, so the page never hard-fails.
  const [eligible, connection, ims, vendors, filing, unclaimed, itcOverview, documents, recon] =
    await Promise.all([
      getEligibleClaimable(userId).catch(() => null),
      getConnectionView(userId).catch(() => null),
      getImsInbox(userId).catch(() => null),
      getVendors(userId).catch(() => null),
      getFilingStatus(userId).catch(() => null),
      getUnclaimedItc(userId).catch(() => null),
      getItcOverview(userId).catch(() => null),
      getUserDocuments(userId).catch(() => null),
      getReconciliation(userId).catch(() => null),
    ])

  // ── Headline ──
  const eligibleAmt = r2(eligible?.eligible ?? 0)
  const unbookedInWindow = r2(eligible?.flagged.unbookedInWindow ?? 0)
  // "Matched a bill to X": the credit actually confirmed by a forwarded bill that
  // reconciled to the portal — the reconcile engine's matched findings, NOT the
  // eligible−unbooked residual (which swept in 2B credit never turned into an
  // unbooked finding, plus whole 2A-fallback months with no bills). Cross-page
  // consistent with the Reconciliation page's "Matched" total.
  const confirmedSlice = recon ? r2(recon.matched.reduce((s, f) => s + f.taxAmount, 0)) : 0

  // ── Watching caption ──
  const latestPeriod = itcOverview?.latestPeriod ?? eligible?.current.period ?? null
  const latestPeriodLabel = latestPeriod ? periodLabel(latestPeriod) : null
  // Distinct vendors across the window (vendors.totals.vendors) — the ONLY supplier
  // count shown here. No fallback to itcOverview.totals.supplierMonths: that figure
  // sums per-month counts (a supplier active 3 months counts 3×), and showing it as
  // "suppliers" was exactly the double-count defect this replaces. 0 is honest.
  const suppliers = vendors?.totals.vendors ?? 0
  // Freshness = the MOST RECENT sync that affects the shown credit — across the 2B
  // snapshots AND the IMS/daily sync. When a 3B backlog freezes 2B, its fetched_at
  // stops advancing while 2A/IMS keep refreshing daily, so the old "2B max ?? ims"
  // showed a stale "updated 9 days ago" for a number actually refreshed yesterday.
  const twobFetched = (itcOverview?.periods ?? []).reduce<string | null>(
    (max, p) => (p.fetchedAt && (!max || p.fetchedAt > max) ? p.fetchedAt : max),
    null,
  )
  const updatedAt = [twobFetched, ims?.syncedAt ?? null].reduce<string | null>(
    (max, t) => (t && (!max || t > max) ? t : max),
    null,
  )

  // ── Backlog / ribbon ──
  const backlog = filing?.backlog ?? null
  const pastCutoffTax = r2(ims?.counts.pastCutoffTax ?? 0)
  const pastCutoffCount = ims?.counts.pastCutoffCount ?? 0

  // ── At-risk vendor (card 3 + recoverable line) ──
  const atRiskTax = r2(vendors?.totals.atRiskTax ?? 0)
  const atRiskVendors = vendors?.totals.atRiskVendors ?? 0
  const topAtRiskVendor = (vendors?.vendors ?? []).find((v) => v.atRiskTax > 0) ?? null
  const topVendorName = topAtRiskVendor?.name ?? null

  // ── 16(4) in-2B-not-claimed bucket (card 4) ──
  const bucketA = r2(
    (unclaimed?.buckets ?? []).find((b) => b.key === "pending_3b")?.amount ?? 0,
  )

  // ── Recoverable / at-risk-outside ──
  const recoverableNow = r2(unclaimed?.totalClaimable ?? 0)
  // At-risk (vendor hasn't filed) — vendors.totals.atRiskTax is the canonical figure;
  // recon.summary.atRiskTax is the fallback. Both MUST implement the same rule
  // (missing_in_2b minus blocked/expired/RCM — see getReconciliation), so the card
  // amount and this hero line can never disagree.
  const atRiskOutside = r2(vendors?.totals.atRiskTax ?? unclaimed?.atRisk?.amount ?? 0)

  // ── Recon review / duplicates (gray cards) ──
  const reconReview = recon?.summary.review ?? 0
  const reconDuplicates = recon?.summary.duplicates ?? 0

  // ── Nearest deadline: the next Section 16(4) cut-off, unless an IMS one is sooner. ──
  const { fy: fy164, iso: deadline164Iso } = next164Deadline(now)
  let nearestIso = deadline164Iso
  const imsNext = ims?.counts.nextDeadline ?? null
  if (imsNext && new Date(imsNext).getTime() < new Date(nearestIso).getTime() && new Date(imsNext).getTime() >= now.getTime()) {
    nearestIso = imsNext
  }
  const nearestDeadline = { label: humanDate(nearestIso), daysLeft: daysUntil(nearestIso, now) }
  const deadline164Label = humanDate(deadline164Iso)

  // ── Breakdown ── (reconciles to the headline: grossAvailable − blockedInPortal = eligible)
  // Gross = the SAME available base eligible uses (2B itc_available + 2A fallback +
  // current-month 2A net), not itcOverview's 2B-only total which omits the current
  // month. Blocked = eligible.reductions.blockedInPortal (17(5) WITH a portal match),
  // NOT vendors.blockedTax (the disjoint missing_in_2b set — it would neither name
  // the right vendors nor reconcile).
  const grossAvailable = r2((eligible?.locked.available ?? 0) + (eligible?.current.net ?? 0))
  const itcUnavailable = r2(itcOverview?.totals.itcUnavailable ?? 0)
  const blockedInPortal = r2(eligible?.reductions.blockedInPortal ?? 0)

  // ── Recent periods (top 3 by recency — itcOverview.periods is newest-first) ──
  const periods = (itcOverview?.periods ?? []).slice(0, 3).map((p) => ({
    label: p.label,
    docs: p.totalDocs,
    itcAvailable: r2(p.itcAvailable),
  }))

  // ── Paused months (filing.incomplete whose reason mentions "paused") ──
  const pausedPeriods = (filing?.incomplete ?? [])
    .filter((p) => (p.reason ?? "").toLowerCase().includes("paused"))
    .map((p) => ({ label: p.label, reason: p.reason ?? "" }))

  // ── Bills captured ──
  const billsCaptured = documents?.length ?? 0

  // ── needsYou cards — built here, in the spec's exact rank order, only if > 0 ──
  const needsYou: ExceptionCard[] = []

  // (1) IMS stuck
  if (pastCutoffTax > 0) {
    needsYou.push({
      id: "ims-stuck",
      tone: "info",
      icon: "Inbox",
      title: `${inr(pastCutoffTax)} of supplier-filed credit is stuck`,
      body: `${pastCutoffCount} invoices stuck behind your pending 3B.`,
      ctaLabel: "Review in IMS →",
      ctaHref: "/dashboard/ims",
      amount: pastCutoffTax,
    })
  }

  // (2) unbooked
  if (unbookedInWindow > 0) {
    needsYou.push({
      id: "unbooked",
      tone: "success",
      icon: "MessageCircle",
      title: `${inr(unbookedInWindow)} is in your 2B but we don't have the bill`,
      body: "Forward the bills to confirm the credit is yours.",
      ctaLabel: "Forward & reconcile →",
      ctaHref: "/dashboard/reconcile",
      amount: unbookedInWindow,
    })
  }

  // (3) at-risk vendor
  if (atRiskTax > 0) {
    const single = atRiskVendors <= 1
    const title = single
      ? `${inr(atRiskTax)} at risk — ${topVendorName ?? "a vendor"} hasn't filed`
      : `${inr(atRiskTax)} at risk across ${atRiskVendors} vendors`
    needsYou.push({
      id: "at-risk-vendor",
      tone: "warning",
      icon: "Store",
      title,
      body: single ? "A nudge usually gets it filed." : "Nudge the biggest one first.",
      ctaLabel: "Nudge vendor →",
      ctaHref: "/dashboard/vendors",
      amount: atRiskTax,
    })
  }

  // (4) unclaimed-16(4)
  if (bucketA > 0) {
    needsYou.push({
      id: "unclaimed-164",
      tone: "warning",
      icon: "CalendarClock",
      title: `${inr(bucketA)} unclaimed for FY ${fy164}`,
      body: `Claimable until ${deadline164Label}, then lost.`,
      ctaLabel: "See ITC tracking →",
      ctaHref: "/dashboard/credit",
      amount: bucketA,
    })
  }

  // (5) review queue
  if (reconReview > 0) {
    needsYou.push({
      id: "review",
      tone: "gray",
      icon: "Eye",
      title: `${reconReview} bills need a second look`,
      body: "Quick confirm on each.",
      ctaLabel: "Review queue →",
      ctaHref: "/dashboard/reconcile",
      amount: reconReview,
    })
  }

  // (6) duplicates
  if (reconDuplicates > 0) {
    needsYou.push({
      id: "duplicates",
      tone: "gray",
      icon: "CopyCheck",
      title: `${reconDuplicates} bill sent twice — counted once, nothing to do`,
      body: "No action needed.",
      ctaLabel: "View in reconcile →",
      ctaHref: "/dashboard/reconcile",
      amount: reconDuplicates,
    })
  }

  const allClear = backlog == null && needsYou.length === 0

  return {
    eligible: eligibleAmt,
    confirmedSlice,
    unbookedInWindow,
    watching: { suppliers, latestPeriodLabel, updatedAt },
    backlog,
    pastCutoffTax,
    connection:
      connection ?? {
        status: "none",
        gstin: null,
        legalName: null,
        live: false,
        tokenExpiresAt: null,
        sessionStartedAt: null,
      },
    needsYou,
    needsYouCount: needsYou.length,
    recoverableNow,
    recoverableIsEstimate: unclaimed?.approx ?? false,
    atRiskOutside,
    topVendorName,
    nearestDeadline,
    breakdown: { grossAvailable, itcUnavailable, blockedInPortal },
    periods,
    pausedPeriods,
    billsCaptured,
    latestPeriodLabel,
    fy: fy164,
    allClear,
  }
}
