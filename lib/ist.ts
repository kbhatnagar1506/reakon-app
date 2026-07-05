// Canonical IST time/date layer for the whole app.
//
// GST/tax is Indian: everything a taxpayer sees or is measured against runs on IST
// (UTC+5:30, no DST). The server runs UTC (Heroku), so any "current month/day" or
// date rendered from raw UTC getters is up to 5.5h off — a month behind in the
// 5.5h after IST midnight on the 1st, or a day behind near midnight. Every period
// boundary, "now/today" computation, and user-facing date/time funnels through here
// so nothing silently computes or displays in UTC.
//
//   • MATH (boundaries, periods, days-left): a fixed +5:30 offset — deterministic
//     and testable (IST has no DST, so a constant offset is exact).
//   • DISPLAY (formatting): Intl with timeZone 'Asia/Kolkata' — correct regardless
//     of the server's or the browser's own timezone.

export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
const IST_TZ = "Asia/Kolkata"

/** `now` shifted so its UTC getters read IST calendar fields. Internal to the math. */
function istShift(now: Date): Date {
  return new Date(now.getTime() + IST_OFFSET_MS)
}

/** IST calendar fields of an instant (0-based month, like Date). */
export function istParts(now: Date = new Date()): { year: number; month0: number; day: number } {
  const d = istShift(now)
  return { year: d.getUTCFullYear(), month0: d.getUTCMonth(), day: d.getUTCDate() }
}

// ── Boundaries (as UTC ISO / epoch-ms, for DB range queries) ──────────────────

/** Start of "today" in IST (00:00 IST), expressed back in UTC. */
export function startOfIstDay(now: Date = new Date()): Date {
  const { year, month0, day } = istParts(now)
  return new Date(Date.UTC(year, month0, day, 0, 0, 0) - IST_OFFSET_MS)
}
/** Start of the current IST month (00:00 IST on the 1st), expressed back in UTC. */
export function startOfIstMonth(now: Date = new Date()): Date {
  const { year, month0 } = istParts(now)
  return new Date(Date.UTC(year, month0, 1, 0, 0, 0) - IST_OFFSET_MS)
}
export const startOfIstDayIso   = (now?: Date) => startOfIstDay(now).toISOString()
export const startOfIstMonthIso = (now?: Date) => startOfIstMonth(now).toISOString()

/** IST calendar date "YYYY-MM-DD" for an instant. */
export function istDateKey(when: Date | string = new Date()): string {
  const d = typeof when === "string" ? new Date(when) : when
  if (Number.isNaN(d.getTime())) return typeof when === "string" ? when : ""
  return istShift(d).toISOString().slice(0, 10)
}

/** Whole IST-calendar-day difference from `now` to a due instant: 0 = due today,
 *  1 = tomorrow, -1 = yesterday. The correct "days left" for a deadline (a plain
 *  ms delta would call a deadline later the same day "1 day" instead of "today"). */
export function istDaysUntil(due: Date | string, now: Date = new Date()): number {
  const a = istDateKey(due), b = istDateKey(now)
  const am = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))
  const bm = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10))
  return Math.round((am - bm) / 86_400_000)
}

// ── Period math (MMYYYY) ──────────────────────────────────────────────────────

/** MMYYYY for the IST month `offset` months from `now` (0 = current, -1 = previous).
 *  Month overflow/underflow (e.g. -1 in January) is normalized by Date.UTC. */
export function istPeriod(now: Date, offset: number): string {
  const ist = istShift(now)
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + offset, 1))
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}${d.getUTCFullYear()}`
}

/** The last `n` COMPLETED IST months as MMYYYY, newest first — ends at the previous
 *  IST month (the current month's return isn't generated yet). Readers and writers
 *  both call this, so their windows can never diverge. */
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

// ── Display (Intl, Asia/Kolkata) ──────────────────────────────────────────────
// Formatters are module-level singletons (constructed once). Safe on server and
// client — pure, no state.

const DATE_FMT = new Intl.DateTimeFormat("en-IN", { timeZone: IST_TZ, day: "numeric", month: "short", year: "numeric" })
const DATETIME_FMT = new Intl.DateTimeFormat("en-IN", { timeZone: IST_TZ, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })
const TIME_FMT = new Intl.DateTimeFormat("en-IN", { timeZone: IST_TZ, hour: "numeric", minute: "2-digit", hour12: true })

function toDate(when: Date | string | null | undefined): Date | null {
  if (when == null) return null
  const d = typeof when === "string" ? new Date(when) : when
  return Number.isNaN(d.getTime()) ? null : d
}

/** "4 Jul 2026" in IST. Returns "—" for null/invalid. */
export function fmtIstDate(when: Date | string | null | undefined): string {
  const d = toDate(when)
  return d ? DATE_FMT.format(d) : "—"
}
/** "4 Jul 2026, 3:30 pm" in IST. */
export function fmtIstDateTime(when: Date | string | null | undefined): string {
  const d = toDate(when)
  return d ? DATETIME_FMT.format(d) : "—"
}
/** "3:30 pm" in IST. */
export function fmtIstTime(when: Date | string | null | undefined): string {
  const d = toDate(when)
  return d ? TIME_FMT.format(d) : "—"
}
