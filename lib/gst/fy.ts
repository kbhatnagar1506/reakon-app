// Canonical Indian-FY + Section 16(4) date math — the ONE place these rules live.
//
// Before this module, fiscalYear() and the 30-Nov 16(4) deadline were re-implemented
// in returns.ts, credit-history.ts, overview-verdict.ts and reconcile.ts — and they
// DRIFTED: returns.ts used plain UTC midnight for 30 Nov, flipping its "recoverable"
// cutoff ~18.5 hours before every other view (which use end-of-day IST). Any new
// consumer imports from here; do not copy these helpers into another file.

/** Indian financial year (Apr–Mar) for an MMYYYY period. "012026" → 2025-26. */
export function fiscalYear(period: string): { fy: string; startYear: number; endYear: number } {
  const mm = Number(period.slice(0, 2))
  const yyyy = Number(period.slice(2))
  const startYear = mm >= 4 ? yyyy : yyyy - 1
  return { fy: `${startYear}-${String(startYear + 1).slice(2)}`, startYear, endYear: startYear + 1 }
}

/** 30 Nov of calendar year `y`, END OF DAY IST (23:59:59 IST = 18:29:59 UTC).
 *  The taxpayer legally has the whole of the 30th to file; a UTC-midnight
 *  materialization would flip "lost / passed" at 05:30 IST that morning. */
export function nov30EodIst(year: number): Date {
  return new Date(Date.UTC(year, 10, 30, 18, 29, 59)) // month 10 = November (0-based)
}

/** Section 16(4) outer limit for an MMYYYY period: 30 Nov (EOD IST) of the FY
 *  following the one the period falls in. */
export function deadline164(period: string): Date {
  return nov30EodIst(fiscalYear(period).endYear)
}

/** True once the Section 16(4) claim window for a bill's invoice date (YYYY-MM-DD…)
 *  has passed. Credit past this line is legally forfeit — it must NOT be shown as
 *  "at risk, recoverable by nudging the vendor". Shared by reconciliation + vendors. */
export function is164Expired(invoiceDate: string | null | undefined, now: Date = new Date()): boolean {
  if (!invoiceDate) return false
  const m = /^(\d{4})-(\d{2})/.exec(invoiceDate)
  if (!m) return false
  const yyyy = Number(m[1]), mm = Number(m[2])
  const fyStartYear = mm >= 4 ? yyyy : yyyy - 1
  return now.getTime() > nov30EodIst(fyStartYear + 1).getTime()
}
