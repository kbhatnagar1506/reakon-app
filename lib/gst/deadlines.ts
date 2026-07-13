// Unified GST deadline engine — the single "date factor" for the whole app.
//
// Every statutory clock a taxpayer runs against, normalized into one DeadlineItem
// shape and classified by urgency (overdue / due this week / upcoming / later):
//
//   • GSTR-1   filing — 11th of the month after the period (monthly filer)
//   • GSTR-3B  filing — 20th of the month after the period (monthly filer)
//   • IMS      deemed-acceptance — 14th of the month after the source period
//   • Sec 16(4) ITC claim outer limit — 30 Nov of the following FY
//   • 180-day  payment reversal (Sec 16(2) 2nd proviso) — invoice date + 180d
//
// All dates are materialized at 23:59:59 IST (18:29:59 UTC) so a deadline is
// inclusive of its due day — consistent with credit-history / overview-verdict.
// Filing frequency defaults to MONTHLY (the common case); QRMP dates (IFF 13th,
// 3B 22nd/24th by state) are a future extension — see FILING_DUE_DAY.

import { getFilingStatus } from "@/lib/gst/periods"
import { getImsInbox, actionableImsItems } from "@/lib/gst/ims"
import { getCreditHistory } from "@/lib/gst/credit-history"
import { get180DayWatch } from "@/lib/gst/reversal"
import { periodLabel } from "@/lib/gst/overview"
import { istDaysUntil } from "@/lib/ist"

export type DeadlineKind = "gstr1" | "gstr3b" | "ims" | "itc_164" | "reversal_180"
export type DeadlineUrgency = "overdue" | "due_soon" | "upcoming" | "later"

export interface DeadlineItem {
  id: string
  kind: DeadlineKind
  title: string
  subtitle: string
  period: string | null       // MMYYYY, when the deadline relates to a return period
  dueDate: string             // ISO (EOD IST)
  daysLeft: number            // whole days; negative = overdue
  urgency: DeadlineUrgency
  amount: number | null       // ₹ at stake, when known
  /** # of underlying returns a grouped overdue row collapses (absent/1 when ungrouped).
   *  So counts reflect actual returns, not grouped rows. */
  groupSize?: number
  ctaLabel: string
  ctaHref: string
}

export interface DeadlinesView {
  items: DeadlineItem[]       // all, soonest due-date first
  buckets: {
    overdue: DeadlineItem[]
    dueSoon: DeadlineItem[]   // 0–7 days
    upcoming: DeadlineItem[]  // 8–30 days
    later: DeadlineItem[]     // 30+ days
  }
  next: DeadlineItem | null   // soonest still-actionable (not overdue) deadline
  counts: { overdue: number; dueSoon: number; total: number }
  totalAtStake: number        // Σ amount across overdue + dueSoon
  asOf: string                // ISO
}

// Monthly-filer statutory due days (day-of-month, in the month AFTER the period).
const FILING_DUE_DAY = { gstr1: 11, gstr3b: 20, ims: 14 } as const
const DUE_SOON_DAYS = 7
const UPCOMING_DAYS = 30

function r0(n: number | null | undefined): number { return Math.round(Number(n) || 0) }

/** A due date = `day` of the month AFTER the given MMYYYY period, at EOD IST. */
function dueDateForPeriod(period: string, day: number): Date | null {
  if (!/^\d{6}$/.test(period)) return null
  const m = Number(period.slice(0, 2)), y = Number(period.slice(2))
  const nm = m === 12 ? 0 : m          // 0-based month of the NEXT month
  const ny = m === 12 ? y + 1 : y
  return new Date(Date.UTC(ny, nm, day, 18, 29, 59)) // 23:59:59 IST
}

function classify(daysLeft: number): DeadlineUrgency {
  if (daysLeft < 0) return "overdue"
  if (daysLeft <= DUE_SOON_DAYS) return "due_soon"
  if (daysLeft <= UPCOMING_DAYS) return "upcoming"
  return "later"
}

/** Keep current-cycle (not-yet-overdue) filings as individual actionable rows, but
 *  COLLAPSE the overdue backlog per return type into one row ("File 4 overdue GSTR-3B
 *  returns") so a months-behind user gets a scannable list, not a wall of red. */
function groupOverdueFilings(filingItems: DeadlineItem[]): DeadlineItem[] {
  const out: DeadlineItem[] = []
  const overdueByKind = new Map<DeadlineKind, DeadlineItem[]>()
  for (const it of filingItems) {
    if (it.urgency === "overdue") {
      const arr = overdueByKind.get(it.kind) ?? []
      arr.push(it)
      overdueByKind.set(it.kind, arr)
    } else {
      out.push(it) // upcoming / due-soon current-cycle filing — stays specific
    }
  }
  for (const [kind, arr] of overdueByKind) {
    if (arr.length === 1) { out.push(arr[0]); continue }
    arr.sort((a, b) => a.dueDate.localeCompare(b.dueDate)) // oldest (most overdue) first
    const oldest = arr[0]
    const label = kind === "gstr1" ? "GSTR-1" : "GSTR-3B"
    out.push({
      ...oldest, // inherits the oldest due date → most-overdue daysLeft, sorts to top
      id: `${kind}:overdue-group`,
      period: null,
      groupSize: arr.length,
      title: `${arr.length} overdue ${label} returns`,
      subtitle: kind === "gstr3b"
        ? `Oldest ${periodLabel(oldest.period ?? "")} — a 3B backlog pauses your 2B.`
        : `Oldest ${periodLabel(oldest.period ?? "")} — blocks buyers' 2B + late fees.`,
    })
  }
  return out
}

function mkItem(o: Omit<DeadlineItem, "daysLeft" | "urgency">, now: Date): DeadlineItem {
  // IST calendar-day difference: a deadline later TODAY reads as 0 ("due today"),
  // not 1 — the count follows the IST calendar the taxpayer lives in, not a
  // rolling 24h window off the server's UTC clock.
  const daysLeft = istDaysUntil(o.dueDate, now)
  return { ...o, daysLeft, urgency: classify(daysLeft) }
}

/**
 * Every upcoming/overdue GST deadline for a user, one normalized list + urgency
 * buckets. Each source is defensive — a thrown/absent source contributes nothing
 * rather than failing the whole view.
 */
export async function getDeadlines(userId: string, now: Date = new Date()): Promise<DeadlinesView> {
  const [filing, ims, history, reversal] = await Promise.all([
    getFilingStatus(userId, now).catch(() => null),
    getImsInbox(userId).catch(() => null),
    getCreditHistory(userId, now).catch(() => null),
    get180DayWatch(userId).catch(() => null),
  ])

  const items: DeadlineItem[] = []

  // ── Filing deadlines: GSTR-1 (11th) + GSTR-3B (20th) for every unfiled,
  //    completed period. Built into a separate list so the overdue BACKLOG can be
  //    grouped (a 6-month-behind user shouldn't see 12 red rows) while the live
  //    current-cycle filing stays as its own actionable item.
  //
  //    Only a period AFTER the last filed return of its type is genuinely overdue:
  //    GST filing is portal-enforced sequential (you can't file a later 3B while an
  //    earlier one is pending), so an "unfiled" flag on a period BEFORE the last
  //    filed one is always a stale/partial-sync artifact — not a real liability.
  //    Without this guard a single ancient synced period with no filed record shows
  //    as e.g. "5 overdue · 425d" and contradicts the "pending since <month>" card.
  const periodKey = (p: string) => Number(p.slice(2) + p.slice(0, 2)) // YYYYMM, sortable
  const fp = filing?.periods ?? []
  const lastFiled1 = fp.filter((p) => p.gstr1Filed).reduce((m, p) => Math.max(m, periodKey(p.period)), 0)
  const lastFiled3b = fp.filter((p) => p.threebFiled).reduce((m, p) => Math.max(m, periodKey(p.period)), 0)
  const filingItems: DeadlineItem[] = []
  for (const p of fp) {
    if (!p.gstr1Filed && periodKey(p.period) > lastFiled1) {
      const due = dueDateForPeriod(p.period, FILING_DUE_DAY.gstr1)
      if (due) filingItems.push(mkItem({
        id: `gstr1:${p.period}`, kind: "gstr1", period: p.period,
        title: `File GSTR-1 for ${p.label}`,
        subtitle: "Outward supplies — late filing hits your buyers' 2B + late fees.",
        dueDate: due.toISOString(), amount: null,
        ctaLabel: "My GST", ctaHref: "/dashboard/gst",
      }, now))
    }
    if (!p.threebFiled && periodKey(p.period) > lastFiled3b) {
      const due = dueDateForPeriod(p.period, FILING_DUE_DAY.gstr3b)
      if (due) filingItems.push(mkItem({
        id: `gstr3b:${p.period}`, kind: "gstr3b", period: p.period,
        title: `File GSTR-3B for ${p.label}`,
        subtitle: "Summary + tax payment. Pending 3B pauses your later 2B.",
        dueDate: due.toISOString(), amount: null,
        ctaLabel: "ITC Tracking", ctaHref: "/dashboard/credit",
      }, now))
    }
  }
  items.push(...groupOverdueFilings(filingItems))

  // ── IMS deemed-acceptance (14th): one item for the pending queue.
  if (ims) {
    const pending = actionableImsItems(ims.items)
    const nextIso = ims.counts.nextDeadline ?? null
    if (pending.length && nextIso) {
      const atStake = r0(pending.reduce((s, it) => s + it.tax, 0))
      items.push(mkItem({
        id: "ims:next", kind: "ims", period: null,
        title: `Act on ${pending.length} IMS invoice${pending.length === 1 ? "" : "s"} before deemed acceptance`,
        subtitle: `Accept / reject by the 14th, or they auto-enter your 2B.`,
        dueDate: new Date(nextIso).toISOString(), amount: atStake,
        ctaLabel: "Review in IMS", ctaHref: "/dashboard/ims",
      }, now))
    }
  }

  // ── Section 16(4) ITC claim outer limit: per FY with unclaimed credit still live.
  for (const d of history?.deadlines ?? []) {
    if (d.passed || d.unclaimed <= 0) continue
    items.push(mkItem({
      id: `itc164:${d.fy}`, kind: "itc_164", period: null,
      title: `Claim FY ${d.fy} ITC before it's lost`,
      subtitle: `Section 16(4) — unclaimed credit forfeits after this date.`,
      dueDate: new Date(d.date).toISOString(), amount: r0(d.unclaimed),
      ctaLabel: "ITC Tracking", ctaHref: "/dashboard/credit",
    }, now))
  }

  // ── 180-day payment reversal: one item per bill near/past its deadline.
  const revItems = [...(reversal?.overdue ?? []), ...(reversal?.dueSoon ?? [])]
  for (const it of revItems) {
    items.push(mkItem({
      id: `rev180:${it.docId}`, kind: "reversal_180", period: null,
      title: `Pay ${it.vendor} to keep ₹${r0(it.itcAmount).toLocaleString("en-IN")} ITC`,
      subtitle: `Invoice ${it.invoiceNo ?? "—"} — unpaid past 180 days reverses this ITC.`,
      dueDate: new Date(it.deadline + "T18:29:59Z").toISOString(), amount: r0(it.itcAmount),
      ctaLabel: "Overview", ctaHref: "/dashboard",
    }, now))
  }

  // Sort soonest-first; stable by kind for equal dates.
  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.kind.localeCompare(b.kind))

  const buckets = {
    overdue:  items.filter((i) => i.urgency === "overdue"),
    dueSoon:  items.filter((i) => i.urgency === "due_soon"),
    upcoming: items.filter((i) => i.urgency === "upcoming"),
    later:    items.filter((i) => i.urgency === "later"),
  }
  const next = items.find((i) => i.urgency !== "overdue") ?? null
  const totalAtStake = r0([...buckets.overdue, ...buckets.dueSoon].reduce((s, i) => s + (i.amount ?? 0), 0))

  return {
    items,
    buckets,
    next,
    // Count actual RETURNS, not grouped rows — a "4 overdue GSTR-1 returns" row is
    // one item but four returns, so the tile must read 4 (+3) = 7, matching the rows.
    counts: {
      overdue: buckets.overdue.reduce((s, i) => s + (i.groupSize ?? 1), 0),
      dueSoon: buckets.dueSoon.reduce((s, i) => s + (i.groupSize ?? 1), 0),
      total: items.length,
    },
    totalAtStake,
    asOf: now.toISOString(),
  }
}
