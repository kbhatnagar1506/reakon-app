// IST-anchored period math — the single source of truth for "which GST month".
//
// GST return periods are Indian (IST = UTC+5:30). The server runs UTC (Heroku), so
// a "current/previous month" computed from raw UTC getters is a MONTH BEHIND for the
// 5.5h after IST midnight on the 1st (18:30–24:00 UTC on the prior day's last date).
// That window let `currentImsPeriod` stamp /ims/save with the wrong period near UTC
// midnight, and drifted the read window a month early.
//
// Every period-boundary helper (window/sync2b/sync2a/ims/periods) funnels through
// here, so readers and writers derive the same IST month and their windows can never
// diverge. Deterministic: pass `now` to make it testable.

export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000

/** `now` shifted so UTC getters read its IST calendar fields. */
function istShift(now: Date): Date {
  return new Date(now.getTime() + IST_OFFSET_MS)
}

/** MMYYYY for the IST month `offset` months from `now` (0 = current, -1 = previous).
 *  Month overflow/underflow (e.g. -1 in January) is normalized by Date.UTC. */
export function istPeriod(now: Date, offset: number): string {
  const ist = istShift(now)
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + offset, 1))
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}${d.getUTCFullYear()}`
}

/** The last `n` COMPLETED IST months as MMYYYY, newest first — ends at the previous
 *  IST month (the current month's return isn't generated yet). */
export function lastNPeriodsIst(n: number, now: Date = new Date()): string[] {
  const ist = istShift(now)
  const out: string[] = []
  let d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1))
  for (let i = 0; i < n; i++) {
    out.push(`${String(d.getUTCMonth() + 1).padStart(2, "0")}${d.getUTCFullYear()}`)
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))
  }
  return out
}
