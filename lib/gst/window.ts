// Canonical read-time period window for GST data.
//
// Mirrors the EXACT period math of sync2b.ts `lastNPeriods` so that read paths
// (dashboards, recon, filters) agree byte-for-byte with what the sync wrote.
// Periods are 'MMYYYY' strings, newest-inclusive, ending with the most recent
// COMPLETED month (the current month's return is never generated yet).
//
// The month boundary follows IST (GST periods are Indian) via the shared
// lib/gst/ist helper that reader AND writer both use. Deterministic: pass `now`.

import { lastNPeriodsIst } from "@/lib/gst/ist"

/**
 * The rolling last-`n` filing periods as 'MMYYYY', newest first — ends at the
 * previous COMPLETED IST month. Identical to sync2b.ts `lastNPeriods`.
 */
export function windowPeriods(now: Date = new Date(), n = 12): string[] {
  return lastNPeriodsIst(n, now)
}

/** True iff `period` ('MMYYYY') falls within the rolling last-`n` window. */
export function inWindow(period: string, now: Date = new Date(), n = 12): boolean {
  return windowPeriods(now, n).includes(period)
}
