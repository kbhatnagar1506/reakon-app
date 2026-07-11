// Deadline reminders — PRODUCER for the notification outbox (lib/notify).
//
// This used to send WhatsApps directly on a fixed daily schedule. It now only
// ENQUEUES deadline events; the 10-minute notify-drain bundles them with whatever
// else happened (2B landed, a vendor filed, IMS cutoff…) into ONE natural brief,
// sent inside the allowed IST windows. Dedupe: one event per (item, offset) —
// re-running the producer any number of times can't double-remind.
//
// Cadence: an item enqueues only when it is EXACTLY 7 / 3 / 1 / 0 days from due.
// IMS is intentionally EXCLUDED here — the gst-ims cron produces its own
// ims_deadline event. Overdue items are left to the dashboard (a daily
// "you're overdue" nag would be spam).

import { getDeadlines, type DeadlineItem } from "@/lib/gst/deadlines"
import { enqueue } from "@/lib/notify/events"
import { periodLabel as canonicalPeriodLabel } from "@/lib/gst/overview"
import { fmtIstDate } from "@/lib/ist"
import { inr } from "@/lib/format"

const REMIND_OFFSETS = new Set([7, 3, 1, 0])

/** Canonical "May 2026" from MMYYYY (lib/gst/overview), null-tolerant for this file. */
function periodLabel(p: string | null): string {
  return p ? canonicalPeriodLabel(p) : ""
}

/** A noun-phrase subject that fits the template's "{{1}} is due {{2}}." scaffold. */
function subjectFor(item: DeadlineItem): string {
  const amt = item.amount ? inr(item.amount) : null
  switch (item.kind) {
    case "gstr1":  return `Your GSTR-1 for ${periodLabel(item.period)}`
    case "gstr3b": return `Your GSTR-3B for ${periodLabel(item.period)}`
    case "itc_164": return amt ? `Your Section 16(4) ITC claim (${amt})` : `Your Section 16(4) ITC claim`
    case "reversal_180": {
      const who = /^Pay (.+?) to keep/.exec(item.title)?.[1] ?? "a vendor"
      return amt ? `${amt} of ITC on your bill from ${who}` : `ITC on your bill from ${who}`
    }
    default: return item.title
  }
}

/** "today" / "tomorrow (20 Jun 2026)" / "in 3 days — 20 Jun 2026". */
function timingFor(item: DeadlineItem): string {
  const d = item.daysLeft
  const date = fmtIstDate(item.dueDate)
  if (d <= 0) return "today"
  if (d === 1) return `tomorrow (${date})`
  return `in ${d} days — ${date}`
}

/** The items eligible to remind about right now (non-IMS, at an exact offset). */
function dueItems(items: DeadlineItem[]): DeadlineItem[] {
  return items
    .filter((i) => i.kind !== "ims" && REMIND_OFFSETS.has(i.daysLeft))
    .sort((a, b) => a.daysLeft - b.daysLeft || (b.amount ?? 0) - (a.amount ?? 0))
}

export interface ReminderResult { sent: boolean; mode?: "enqueued"; count?: number; reason?: string }

/**
 * Enqueue the owner's due-soon GST deadline events for the notification drain.
 * No-ops when nothing is at an offset today. The drain owns phone lookup,
 * session-window choice, bundling, IST windows and the daily cap.
 */
export async function maybeSendDeadlineReminders(userId: string, now: Date = new Date()): Promise<ReminderResult> {
  const view = await getDeadlines(userId, now).catch(() => null)
  if (!view) return { sent: false, reason: "no_deadlines_view" }

  const items = dueItems(view.items)
  if (!items.length) return { sent: false, reason: "nothing_due" }

  for (const it of items) {
    await enqueue(userId, "deadline_generic", {
      subject: subjectFor(it),
      timing: timingFor(it),
      why: it.subtitle,
      amount: it.amount ?? null,
      amountLabel: it.amount ? inr(it.amount) : null,
      daysLeft: it.daysLeft,
      kind: it.kind,
    }, {
      dedupeKey: `deadline:${userId}:${it.id}:${it.daysLeft}`,
      priority: it.daysLeft <= 1 ? "urgent" : "normal",
    })
  }
  return { sent: true, mode: "enqueued", count: items.length }
}
