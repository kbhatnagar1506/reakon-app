// Canonical read-time period window for GST data.
//
// Mirrors the EXACT period math of sync2b.ts `lastNPeriods` so that read paths
// (dashboards, recon, filters) agree byte-for-byte with what the sync wrote.
// Periods are 'MMYYYY' strings, newest-inclusive, ending with the most recent
// COMPLETED month (the current month's return is never generated yet).
//
// Dependency-free and deterministic: pass `now` to make it testable.

/**
 * The rolling last-`n` filing periods as 'MMYYYY', newest first.
 *
 * Starts at the first day of the PREVIOUS month in UTC (to avoid TZ drift) and
 * walks backwards, identical to sync2b.ts `lastNPeriods`.
 */
export function windowPeriods(now: Date = new Date(), n = 12): string[] {
  const out: string[] = []
  let d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  for (let i = 0; i < n; i++) {
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0")
    out.push(`${mm}${d.getUTCFullYear()}`)
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))
  }
  return out
}

/** True iff `period` ('MMYYYY') falls within the rolling last-`n` window. */
export function inWindow(period: string, now: Date = new Date(), n = 12): boolean {
  return windowPeriods(now, n).includes(period)
}
