// Explicit per-period GSTR-3B filing state.
//
// The credit path needs to tell three cases apart, and conflating them is the
// root of the Apr-2025 phantom (audit RC-1):
//
//   filed       — a 3B for this period was filed. Its claimed_total is real.
//   pending     — the 3B is genuinely still owed (a filed=false row, or a period
//                 AFTER the last filed 3B — a real backlog). Credit here really
//                 is unclaimed-because-unfiled.
//   not_synced  — we simply have no 3B row for this period AND it sits at/before
//                 our 3B coverage, i.e. a data/backfill gap. We CANNOT conclude
//                 its credit is unclaimed — so it must NOT be booked as recoverable.
//
// The old heuristic `claimed === null ? unclaimed : variance` treated `not_synced`
// exactly like `pending`, so Apr-2025 (a ₹5,57,381 2B with no 3B row, predating
// our 3B coverage which starts Jun-2025) was booked as ₹5.57L "recoverable".

import { createServerClient } from "@/lib/supabase/server"

export type FilingState = "filed" | "pending" | "not_synced"

const key = (p: string) => Number(p.slice(2) + p.slice(0, 2))

export interface FilingStates {
  /** The 3B filing state of a period ('MMYYYY'). */
  stateOf(period: string): FilingState
  filedPeriods: Set<string>
  /** The most recent period with a filed 3B (the backlog boundary), or null. */
  lastFiled: string | null
}

export async function getFilingStates(userId: string): Promise<FilingStates> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gstr3b_summaries")
    .select("retperiod, filed")
    .eq("user_id", userId)
    .eq("is_current", true)
  return buildFilingStates((data ?? []) as { retperiod: string; filed: boolean }[])
}

/** Pure builder (unit-testable without a DB). */
export function buildFilingStates(rows: { retperiod: string; filed: boolean }[]): FilingStates {
  const filedPeriods = new Set(rows.filter((r) => r.filed).map((r) => r.retperiod))
  const explicitPending = new Set(rows.filter((r) => !r.filed).map((r) => r.retperiod))
  const lastFiled = [...filedPeriods].reduce<string | null>(
    (mx, p) => (mx === null || key(p) > key(mx) ? p : mx),
    null,
  )
  return {
    filedPeriods,
    lastFiled,
    stateOf(period: string): FilingState {
      if (filedPeriods.has(period)) return "filed"
      if (explicitPending.has(period)) return "pending"
      // No 3B row. After the last filed 3B → a real backlog (pending); at or
      // before it → outside our 3B coverage (a data gap) → not_synced.
      if (lastFiled && key(period) > key(lastFiled)) return "pending"
      return "not_synced"
    },
  }
}
