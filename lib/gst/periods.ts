// Filing-status + incompleteness read layer. Derives, per expected return period,
// whether GSTR-1 / 3B / 2B are present — WITHOUT a new table (presence in the
// existing stores is the source of truth). Surfaces the gaps the dashboards used
// to hide, and detects the "3B backlog → 2B paused" state (GTR2B-002): when a
// taxpayer stops filing 3B, GSTN stops generating their 2B for later months.

import { createServerClient } from "@/lib/supabase/server"
import { periodLabel } from "@/lib/gst/overview"

function fiscalYear(period: string): string {
  const mm = Number(period.slice(0, 2))
  const yyyy = Number(period.slice(2))
  const startYear = mm >= 4 ? yyyy : yyyy - 1
  return `${startYear}-${String(startYear + 1).slice(2)}`
}
function periodKey(p: string): number { return Number(p.slice(2) + p.slice(0, 2)) }

/** Inclusive list of MMYYYY periods from start→end (chronological). */
function periodsBetween(start: string, end: string): string[] {
  const out: string[] = []
  let m = Number(start.slice(0, 2)), y = Number(start.slice(2))
  const em = Number(end.slice(0, 2)), ey = Number(end.slice(2))
  // guard against runaway loops
  for (let i = 0; i < 240; i++) {
    out.push(`${String(m).padStart(2, "0")}${y}`)
    if (m === em && y === ey) break
    m++; if (m > 12) { m = 1; y++ }
  }
  return out
}

/** Previous completed month as MMYYYY (the latest period a return can exist for). */
function prevMonth(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}${d.getUTCFullYear()}`
}

export type PeriodStatus = "complete" | "partial" | "missing"

export interface PeriodFiling {
  period: string
  label: string
  fy: string
  gstr1Filed: boolean
  threebFiled: boolean
  twobReady: boolean
  status: PeriodStatus
  reason: string | null
}

export interface FilingStatus {
  /** Expected periods, newest first (from earliest synced period to last completed month). */
  periods: PeriodFiling[]
  /** Periods that aren't fully complete (newest first). */
  incomplete: PeriodFiling[]
  /** 3B backlog: filing stopped, blocking later 2B generation. null when caught up. */
  backlog: {
    firstUnfiled: string
    firstUnfiledLabel: string
    periods: string[]
    labels: string[]
    twobPaused: string[]   // unfiled periods whose 2B also isn't generated
  } | null
  hasGaps: boolean
}

export async function getFilingStatus(userId: string, now: Date = new Date()): Promise<FilingStatus> {
  const supabase = createServerClient()
  const [{ data: g1 }, { data: g3b }, { data: g2b }] = await Promise.all([
    supabase.from("gstr1_summaries").select("retperiod, filed").eq("user_id", userId).eq("is_current", true),
    supabase.from("gstr3b_summaries").select("retperiod, filed").eq("user_id", userId).eq("is_current", true),
    supabase.from("gstr2b_snapshots").select("rtnprd").eq("user_id", userId).eq("is_current", true).eq("status", "ready"),
  ])

  const g1Set = new Set((g1 ?? []).filter((r) => r.filed).map((r) => r.retperiod as string))
  const g3bSet = new Set((g3b ?? []).filter((r) => r.filed).map((r) => r.retperiod as string))
  const g2bSet = new Set((g2b ?? []).map((r) => r.rtnprd as string))

  const allSynced = [...g1Set, ...g3bSet, ...g2bSet]
  if (allSynced.length === 0) {
    return { periods: [], incomplete: [], backlog: null, hasGaps: false }
  }

  const earliest = allSynced.reduce((min, p) => (periodKey(p) < periodKey(min) ? p : min), allSynced[0])
  const end = prevMonth(now)
  // Always reach at least the previous completed month; extend FURTHER when synced
  // data is ahead of the clock (never shrink to the latest data).
  const endKey = Math.max(periodKey(end), ...allSynced.map(periodKey))
  const endPeriod = allSynced.concat(end).reduce((acc, p) => (periodKey(p) === endKey ? p : acc), end)

  // Last filed 3B — hoisted above the period map so the "missing" branch can
  // distinguish a genuine pre-filing gap from a 3B-backlog month (where 3B has
  // stopped and GSTN has paused 2B generation). Keeps this layer consistent with
  // the ComplianceBanner / IMS at-risk copy on the same page (GTR2B-002).
  const filed3b = [...g3bSet].sort((a, b) => periodKey(a) - periodKey(b))
  const lastFiled3b = filed3b[filed3b.length - 1] ?? null

  const expectedChrono = periodsBetween(earliest, endPeriod)
  const periods: PeriodFiling[] = expectedChrono
    .map((p) => {
      const gstr1Filed = g1Set.has(p)
      const threebFiled = g3bSet.has(p)
      const twobReady = g2bSet.has(p)
      let status: PeriodStatus
      let reason: string | null = null
      if (twobReady && threebFiled) {
        status = "complete"
      } else if (!twobReady && !threebFiled && !gstr1Filed) {
        // A backlog month (after the last filed 3B) reads as "3B pending · 2B paused"
        // to match the banner; a genuine pre-filing gap keeps the generic copy.
        const inBacklog = lastFiled3b != null && periodKey(p) > periodKey(lastFiled3b)
        status = inBacklog ? "partial" : "missing"
        reason = inBacklog ? "GSTR-3B pending · 2B paused" : "No return data yet"
      } else {
        status = "partial"
        reason = !threebFiled && !twobReady ? "GSTR-3B not filed · 2B not generated"
          : !threebFiled ? "GSTR-3B not filed"
          : !twobReady ? "2B not generated"
          : "GSTR-1 not filed"
      }
      return { period: p, label: periodLabel(p), fy: fiscalYear(p), gstr1Filed, threebFiled, twobReady, status, reason }
    })
    .sort((a, b) => periodKey(b.period) - periodKey(a.period))

  const incomplete = periods.filter((p) => p.status !== "complete")

  // 3B backlog: the run of unfiled-3B periods after the last filed 3B.
  // (lastFiled3b is computed above, before the period map.)
  let backlog: FilingStatus["backlog"] = null
  if (lastFiled3b) {
    const after = periods
      .filter((p) => periodKey(p.period) > periodKey(lastFiled3b) && !p.threebFiled)
      .sort((a, b) => periodKey(a.period) - periodKey(b.period)) // chronological
    if (after.length) {
      backlog = {
        firstUnfiled: after[0].period,
        firstUnfiledLabel: after[0].label,
        periods: after.map((p) => p.period),
        labels: after.map((p) => p.label),
        twobPaused: after.filter((p) => !p.twobReady).map((p) => p.period),
      }
    }
  }

  return { periods, incomplete, backlog, hasGaps: incomplete.length > 0 }
}
