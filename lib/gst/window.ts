// Canonical read-time period window for GST data.
//
// Mirrors the EXACT period math of sync2b.ts `lastNPeriods` so that read paths
// (dashboards, recon, filters) agree byte-for-byte with what the sync wrote.
// Periods are 'MMYYYY' strings, newest-inclusive, ending with the most recent
// COMPLETED month (the current month's return is never generated yet).
//
// The month boundary follows IST (GST periods are Indian) via the shared
// lib/gst/ist helper that reader AND writer both use. Deterministic: pass `now`.

import { lastNPeriodsIst, istParts, istPeriod } from "@/lib/ist"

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

// ── Named windows: express INTENT so co-located figures share one span ───────
// The dashboards need exactly two windows, and mixing them on one screen is the
// root of the "Claimed > Claimable" / "8 of 8 filed vs 6 incomplete" confusion:
//
//   • currentWindow — the rolling 12-month "current picture". Use for every
//     live figure (2B available, reconcile, vendors, IMS, the month cards).
//   • claimWindow   — the §16(4) reach: far enough back to still-claimable
//     credit, and NO further. ITC for FY (Apr y … Mar y+1) is claimable until
//     30 Nov (y+1); this window starts at April of the OLDEST FY whose 30-Nov
//     deadline is still in the future, so nothing past its deadline is shown.
//     Use ONLY for the unclaimed-ITC / 16(4) surfaces, and label them as such.
//
// A read must pick one and say which. (Replaces the bare `windowPeriods(now,20)`
// magic in credit-history, which over-reached into periods past their deadline.)

/** The rolling 12-month current-picture window. */
export function currentWindow(now: Date = new Date()): string[] {
  return windowPeriods(now, 12)
}

/**
 * The §16(4) claim window: from April of the oldest FY still within its 30-Nov
 * claim deadline, through the previous completed month. May be SHORTER than the
 * current window — once an FY's 30-Nov deadline passes, its ITC is lost, not
 * claimable, so it correctly drops out of this window (but not the current one).
 */
export function claimWindow(now: Date = new Date()): string[] {
  const { year, month0 } = istParts(now)
  const month = month0 + 1
  const curFyStartYear = month >= 4 ? year : year - 1
  // The PREVIOUS FY (curFyStartYear-1 … curFyStartYear) is claimable until
  // 30 Nov (curFyStartYear), 23:59:59 IST (= 18:29:59 UTC). If that instant is
  // still ahead, reach back one more FY.
  const prevFyDeadline = Date.UTC(curFyStartYear, 10, 30, 18, 29, 59)
  const oldestFyStartYear = now.getTime() <= prevFyDeadline ? curFyStartYear - 1 : curFyStartYear
  const end = istPeriod(now, -1) // previous completed month, 'MMYYYY'
  const endMonths = Number(end.slice(2)) * 12 + Number(end.slice(0, 2))
  const startMonths = oldestFyStartYear * 12 + 4 // April of that FY
  const n = endMonths - startMonths + 1
  return windowPeriods(now, Math.max(1, n))
}
