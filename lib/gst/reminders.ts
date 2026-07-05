// Deadline reminders over WhatsApp — proactively nudge the account OWNER about
// their upcoming GST deadlines (the ones the dashboard's deadline engine already
// computes). Mirrors the IMS-digest delivery model:
//
//   in 24h session window  → free-form message (rich, lists every item)
//   outside the window     → approved template (single reminder, or a digest for 2+)
//
// Cadence: fire only when an item is EXACTLY 7 / 3 / 1 / 0 days from due. With a
// once-daily cron each offset lands once, so a deadline reminds at most 4 times and
// we need no "already-sent" table to dedupe. IMS is intentionally EXCLUDED here —
// it has its own daily digest (maybeSendImsDigest). Overdue items are left to the
// dashboard for now (a daily "you're overdue" nag would be spam).

import { createServerClient } from "@/lib/supabase/server"
import { getDeadlines, type DeadlineItem } from "@/lib/gst/deadlines"
import { sendMessage, sendDeadlineReminder, sendDeadlineDigestTemplate } from "@/lib/whatsapp"
import { fmtIstDate } from "@/lib/ist"
import { inr } from "@/lib/format"

const REMIND_OFFSETS = new Set([7, 3, 1, 0])

/** True if the user texted us in the last 23h (their 24h WhatsApp session is open). */
async function isInSessionWindow(userId: string): Promise<boolean> {
  const supabase = createServerClient()
  const since = new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString()
  const { count } = await supabase
    .from("whatsapp_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("direction", "inbound")
    .gte("created_at", since)
  return (count ?? 0) > 0
}

/** "May 2026" from MMYYYY. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
function periodLabel(p: string | null): string {
  if (!p || !/^\d{6}$/.test(p)) return p ?? ""
  return `${MONTHS[Number(p.slice(0, 2)) - 1] ?? "?"} ${p.slice(2)}`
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

function freeformBody(items: DeadlineItem[]): string {
  const lines = [`⏰ ${items.length === 1 ? "A GST deadline is" : `${items.length} GST deadlines are`} coming up:`, ""]
  for (const it of items.slice(0, 8)) lines.push(`• ${subjectFor(it)} — due ${timingFor(it)}`)
  if (items.length > 8) lines.push(`… +${items.length - 8} more`)
  lines.push("", "Open your deadlines: https://app.reakon.in/dashboard/deadlines")
  return lines.join("\n")
}

export interface ReminderResult { sent: boolean; mode?: "freeform" | "reminder" | "digest"; count?: number; reason?: string }

/**
 * Send the owner their due-soon GST deadline reminders. No-ops when nothing is at
 * an offset today or the user has no phone.
 */
export async function maybeSendDeadlineReminders(userId: string, now: Date = new Date()): Promise<ReminderResult> {
  const view = await getDeadlines(userId, now).catch(() => null)
  if (!view) return { sent: false, reason: "no_deadlines_view" }

  const items = dueItems(view.items)
  if (!items.length) return { sent: false, reason: "nothing_due" }

  const supabase = createServerClient()
  const { data: user } = await supabase.from("users").select("phone").eq("id", userId).maybeSingle()
  if (!user?.phone) return { sent: false, reason: "no_phone" }
  const phone = user.phone as string

  // In-window → one rich free-form message covering everything.
  if (await isInSessionWindow(userId)) {
    await sendMessage({ phone, body: freeformBody(items), userId })
    return { sent: true, mode: "freeform", count: items.length }
  }

  // Out-of-window → approved template. One item = single reminder; 2+ = digest.
  if (items.length === 1) {
    const it = items[0]
    await sendDeadlineReminder({ phone, subject: subjectFor(it), timing: timingFor(it), why: it.subtitle, userId })
    return { sent: true, mode: "reminder", count: 1 }
  }

  const soonest = items[0]
  const totalAmt = items.reduce((s, i) => s + (i.amount ?? 0), 0)
  const stake = totalAmt > 0 ? ` ${inr(totalAmt)} of ITC at stake.` : ""
  const summary = `Soonest: ${subjectFor(soonest)}, due ${timingFor(soonest)}.${stake}`
  await sendDeadlineDigestTemplate({ phone, count: items.length, summary, userId })
  return { sent: true, mode: "digest", count: items.length }
}
