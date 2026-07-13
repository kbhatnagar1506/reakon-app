// "ITC Credits" history (A4): per-month Claimable (GSTR-2B) vs Claimed (GSTR-3B
// Table 4), with the unclaimed gap split into At Risk (still claimable before the
// Section 16(4) deadline) and Lost (deadline passed → forfeited), plus the
// Section 16(4) deadline schedule per financial year.
//
// HONEST SCOPE: Claimable is the 2B b2b ITC; Claimed is the full 3B Table-4 net
// ITC (which also includes imports/ISD/RCM). For a services taxpayer these align
// closely, but a precise invoice-level "At Risk" needs books↔2B reconciliation —
// not built yet. Rule 37 (180-day vendor-unpaid reversal) needs payment data from
// books and is intentionally omitted here.

import { createServerClient } from "@/lib/supabase/server"
import { periodLabel } from "@/lib/gst/overview"
import { windowPeriods, currentWindow } from "@/lib/gst/window"
import { buildFilingStates } from "@/lib/gst/filing-state"
import { fiscalYear, deadline164 } from "@/lib/gst/fy"

export interface CreditMonth {
  period: string            // MMYYYY
  label: string             // "Jan 2026"
  fy: string                // "2025-26"
  claimable: number         // 2B ITC available
  claimed: number | null    // 3B Table-4 net ITC (null if 3B not synced)
  variance: number | null   // claimable - claimed
  atRisk: number            // unclaimed (gap > 0) while deadline is in the future
  lost: number              // unclaimed (gap > 0) after the deadline passed
  deadline: string          // ISO date — 30 Nov of the following FY
  deadlinePassed: boolean
  status: "filed" | "pending"
  /** No 3B for this period AND it predates our 3B coverage — a data gap, not a
   *  real filing state. Excluded from the current-picture month table. */
  notSynced: boolean
  invoiceCount: number
}

export interface FyDeadline {
  fy: string
  date: string              // ISO
  daysLeft: number          // negative once passed
  unclaimed: number         // sum of At Risk for the FY
  passed: boolean
}

export interface CreditHistory {
  months: CreditMonth[]     // newest first
  totals: { claimable: number; claimed: number; atRisk: number; lost: number }
  /** 12-month "claimed" (current window) — for co-locating with the 12-month
   *  claimable hero so Claimed ≤ Claimable and both match My-GST. */
  currentClaimed: number
  deadlines: FyDeadline[]   // upcoming first
  lastSynced: string | null
  /** True when the at-risk/lost SPLIT is an estimate: for filed months we compare
   *  2B b2b ITC against the FULL 3B Table-4 net (which also carries imports/ISD/RCM),
   *  so the gap is approximate for anyone with those. Precise needs invoice-level
   *  books↔2B recon. Consumers should label the figure as an estimate, not exact. */
  approx: boolean
}

function r2(n: number): number { return Math.round(n * 100) / 100 }
function periodKey(p: string): number { return Number(p.slice(2) + p.slice(0, 2)) }

export async function getCreditHistory(userId: string, now: Date = new Date()): Promise<CreditHistory> {
  const supabase = createServerClient()
  // 20 months, not the usual 12: Section 16(4) keeps a period's ITC claimable until
  // 30 Nov of the FOLLOWING FY, so on the last legally-open day the oldest
  // still-claimable period (April of that FY) can be up to 20 months back. A plain
  // 12-month window would silently drop it — understating "claim before it's lost"
  // exactly when the deadline is closest. This ONLY widens this read; every other
  // consumer of windowPeriods()/the sync writers are untouched.
  const window = windowPeriods(now, 20)
  const [{ data: twob }, { data: threeb }] = await Promise.all([
    supabase
      .from("gstr2b_snapshots")
      .select("rtnprd, itc_available, total_docs, fetched_at")
      .eq("user_id", userId).eq("is_current", true).eq("status", "ready").in("rtnprd", window),
    supabase
      .from("gstr3b_summaries")
      .select("retperiod, claimed_total, filed")
      .eq("user_id", userId).eq("is_current", true).in("retperiod", window),
  ])

  const claimedByPeriod = new Map<string, number>()
  for (const r of threeb ?? []) {
    if (r.filed) claimedByPeriod.set(r.retperiod as string, Number(r.claimed_total ?? 0))
  }

  // Distinguish a GENUINELY pending 3B (real unclaimed) from a period we simply
  // never synced a 3B for (a data gap — must NOT be booked as recoverable). Built
  // from the 3B rows already fetched; the newest filed period (the backlog
  // boundary) is inside this window.
  const filing = buildFilingStates((threeb ?? []).map((r) => ({ retperiod: r.retperiod as string, filed: !!r.filed })))

  // 12-month claimed, for the pillar that sits beside the 12-month claimable hero.
  // (totals.claimed stays on the full 16(4) window for the deadline section.)
  const curWin = new Set(currentWindow(now))
  let currentClaimed = 0
  for (const [p, c] of claimedByPeriod) if (curWin.has(p)) currentClaimed = r2(currentClaimed + c)

  let lastSynced: string | null = null
  const months: CreditMonth[] = (twob ?? []).map((r) => {
    const period = r.rtnprd as string
    const fetchedAt = (r.fetched_at as string) ?? null
    if (fetchedAt && (!lastSynced || fetchedAt > lastSynced)) lastSynced = fetchedAt

    const claimable = Number(r.itc_available ?? 0)
    const claimed = claimedByPeriod.has(period) ? claimedByPeriod.get(period)! : null
    const variance = claimed === null ? null : r2(claimable - claimed)
    // Unclaimed gap. 3B FILED → claimable − claimed. 3B PENDING (claimed null, but
    // the 2B is generated — we're iterating 2B rows) → the WHOLE 2B is unclaimed:
    // nothing has been taken yet and the 16(4) clock is running. Previously this
    // was 0, so a user with a 3B backlog saw "Recoverable now: ₹0" while lakhs of
    // generated-2B credit sat unclaimed.
    // Only book unclaimed credit we can actually stand behind:
    //   filed      → claimable − claimed (the real variance)
    //   pending    → the whole generated 2B (unfiled; the 16(4) clock is running)
    //   not_synced → 0 — no 3B for this period AND it predates our 3B coverage,
    //                so it's a data gap, NOT ₹X of recoverable credit (Apr-2025).
    const state = filing.stateOf(period)
    const gap = state === "not_synced" ? 0
      : state === "pending" ? Math.max(0, r2(claimable))
      : (variance !== null && variance > 0 ? variance : 0)
    const deadline = deadline164(period)
    const deadlinePassed = now.getTime() > deadline.getTime()

    return {
      period,
      label: periodLabel(period),
      fy: fiscalYear(period).fy,
      claimable: r2(claimable),
      claimed: claimed === null ? null : r2(claimed),
      variance,
      atRisk: deadlinePassed ? 0 : r2(gap),
      lost: deadlinePassed ? r2(gap) : 0,
      deadline: deadline.toISOString(),
      deadlinePassed,
      status: (claimed === null ? "pending" : "filed") as CreditMonth["status"],
      notSynced: state === "not_synced",
      invoiceCount: Number(r.total_docs ?? 0),
    }
  }).sort((a, b) => periodKey(b.period) - periodKey(a.period))

  const totals = months.reduce(
    (acc, m) => {
      acc.claimable = r2(acc.claimable + m.claimable)
      acc.claimed = r2(acc.claimed + (m.claimed ?? 0))
      acc.atRisk = r2(acc.atRisk + m.atRisk)
      acc.lost = r2(acc.lost + m.lost)
      return acc
    },
    { claimable: 0, claimed: 0, atRisk: 0, lost: 0 },
  )

  // Section 16(4) deadline schedule, grouped by FY.
  const byFy = new Map<string, { date: Date; unclaimed: number }>()
  for (const m of months) {
    const e = byFy.get(m.fy) ?? { date: new Date(m.deadline), unclaimed: 0 }
    e.unclaimed = r2(e.unclaimed + m.atRisk)
    byFy.set(m.fy, e)
  }
  const deadlines: FyDeadline[] = [...byFy.entries()]
    .map(([fy, e]) => ({
      fy,
      date: e.date.toISOString(),
      daysLeft: Math.ceil((e.date.getTime() - now.getTime()) / 86_400_000),
      unclaimed: e.unclaimed,
      passed: now.getTime() > e.date.getTime(),
    }))
    .sort((a, b) => a.date.localeCompare(b.date))

  // The split is approximate whenever a FILED month feeds it (its claimed figure is
  // the full 3B Table-4 net, incl. imports/ISD/RCM). Pending months use the whole 2B
  // (exact), so they don't make it approximate.
  const approx = months.some((m) => m.status === "filed")

  return { months, totals, currentClaimed, deadlines, lastSynced, approx }
}
