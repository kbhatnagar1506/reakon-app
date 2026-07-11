// IMS-over-WhatsApp — after the daily IMS sync, notify the account owner about
// invoices that still need an Accept / Reject / Pending decision.
//
// Inside 24h session window → free-form digest with the full numbered list.
// Outside window (or first contact of the day) → approved template that just
// surfaces the count + ITC at stake, with "Reply LIST" CTA. The user's LIST
// reply then triggers buildImsDigestForUser() (always in-window at that point).
//
// The pending list is derived from getImsInbox + actionableImsItems — the SAME
// canonical set (same filter, same order) the dashboard and the agent's
// get_ims_inbox/stage_ims_decision use. One numbering per user, everywhere;
// settled (deemed-accepted) and already-queued invoices never re-nag; tax uses
// the inbox's signed, cess-inclusive figure.

import { setPendingAction, IMS_REVIEW_TTL_MS } from "@/lib/followups/state"
import { getImsInbox, actionableImsItems, type ImsInboxItem } from "@/lib/gst/ims"
import { enqueue } from "@/lib/notify/events"
import { inr } from "@/lib/format"

const SHOWN = 10 // invoices listed in the message; the payload still numbers ALL

export function buildImsDigestMessage(invoices: ImsInboxItem[]): string {
  const total = invoices.reduce((s, inv) => s + inv.tax, 0)
  const lines: string[] = []
  const shown = invoices.slice(0, SHOWN)
  const overflow = invoices.length - shown.length

  if (invoices.length === 1) {
    const inv = invoices[0]
    lines.push(`🧾 IMS — 1 invoice needs your decision`)
    lines.push(``)
    lines.push(`1. ${inv.supplierName ?? "Unknown vendor"} · ${inr(inv.tax)} · ${inv.docNumber ?? "–"}`)
    lines.push(``)
    lines.push(`Reply:`)
    lines.push(`A — accept`)
    lines.push(`R — reject`)
    lines.push(`P — pend (decide later)`)
    lines.push(`0 — skip for now`)
  } else {
    lines.push(`🧾 IMS — ${invoices.length} invoices need your decision`)
    lines.push(`Total ITC at stake: ${inr(total)}`)
    lines.push(``)
    shown.forEach((inv, i) => {
      lines.push(`${i + 1}. ${inv.supplierName ?? "Unknown"} · ${inr(inv.tax)} · ${inv.docNumber ?? "–"}`)
    })
    if (overflow > 0) lines.push(`… +${overflow} more, numbered ${shown.length + 1}–${invoices.length} (full list in the dashboard)`)
    lines.push(``)
    lines.push(`Reply:`)
    lines.push(`A — accept ALL ${invoices.length}`)
    lines.push(`R — reject ALL ${invoices.length}`)
    lines.push(`P — pend ALL ${invoices.length}`)
    lines.push(`A 1,3 — accept specific (by number)`)
    lines.push(`R 2 — reject specific`)
    lines.push(`0 — skip for now`)
  }

  return lines.join("\n")
}

/** Store the reply-routing pending action whose numbering matches the digest. */
async function storeDigestPending(userId: string, invoices: ImsInboxItem[]): Promise<void> {
  await setPendingAction(userId, {
    action_type: "ims_review",
    document_id: null,
    payload: {
      invoices: invoices.map((inv, i) => ({
        n: i + 1,
        id: inv.id,
        name: inv.supplierName ?? "Unknown",
        itc: inv.tax,
      })),
    },
    ttlMs: IMS_REVIEW_TTL_MS,
  })
}

/**
 * Build + store the IMS digest for a user, returning the message body.
 * Used for on-demand "LIST" / "IMS" replies — no session-window check needed
 * since the user just texted us (they are in the window).
 * Returns a "you're all caught up" string when nothing is pending.
 */
export async function buildImsDigestForUser(userId: string): Promise<string> {
  const inbox = await getImsInbox(userId)
  const actionable = actionableImsItems(inbox.items)
  if (!actionable.length) return "You're all caught up — no pending IMS invoices right now. ✅"

  await storeDigestPending(userId, actionable)
  return buildImsDigestMessage(actionable)
}

/**
 * After an IMS sync, ENQUEUE an ims_deadline event for the notification drain
 * (this used to send the digest directly on the cron's fixed schedule). The
 * drain's bundled brief carries the count + ITC + "reply LIST" CTA; the user's
 * LIST reply triggers buildImsDigestForUser() in the inbound handler, which
 * stores the numbered pending action — the A/R/P reply flow is unchanged.
 *
 * Dedupe: one event per (count, cutoff-date) — a re-sync with the same pending
 * set can't re-enqueue; a CHANGED set (new invoices / new cutoff) can.
 */
export async function maybeSendImsDigest(userId: string): Promise<{ sent: boolean; reason?: string; mode?: string }> {
  const inbox = await getImsInbox(userId)
  const actionable = actionableImsItems(inbox.items)
  if (!actionable.length) return { sent: false, reason: "no_pending" }

  const totalItcAmount = actionable.reduce((s, inv) => s + inv.tax, 0)
  const cutoff = inbox.counts.nextDeadline ?? "none"
  const daysToCutoff = inbox.counts.nextDeadline
    ? Math.ceil((new Date(inbox.counts.nextDeadline).getTime() - Date.now()) / 86_400_000)
    : null

  await enqueue(userId, "ims_deadline", {
    count: actionable.length,
    taxAtStake: Math.max(0, totalItcAmount),
    nextDeadline: inbox.counts.nextDeadline ?? null,
    daysToCutoff,
  }, {
    dedupeKey: `ims:${userId}:${cutoff}:${actionable.length}`,
    priority: daysToCutoff != null && daysToCutoff <= 1 ? "urgent" : "normal",
  })
  return { sent: true, mode: "enqueued" }
}
