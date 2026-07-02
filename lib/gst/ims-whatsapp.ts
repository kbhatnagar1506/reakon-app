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

import { createServerClient } from "@/lib/supabase/server"
import { sendMessage, sendImsDigestTemplate } from "@/lib/whatsapp"
import { setPendingAction, IMS_REVIEW_TTL_MS } from "@/lib/followups/state"
import { getImsInbox, actionableImsItems, type ImsInboxItem } from "@/lib/gst/ims"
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

/** True if the user has sent us a WhatsApp message in the last 23 hours. */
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
 * After an IMS sync, notify the user about invoices still needing a decision.
 *
 * In-window  → free-form numbered digest (user can reply A/R/P immediately).
 * Out-of-window → approved template (count + ITC at stake, "Reply LIST" CTA).
 *                 User replies LIST → triggers buildImsDigestForUser() in the
 *                 inbound handler, which is always in-window at that point.
 *
 * No-ops when: nothing actionable, no phone.
 */
export async function maybeSendImsDigest(userId: string): Promise<{ sent: boolean; reason?: string; mode?: string }> {
  const supabase = createServerClient()

  const inbox = await getImsInbox(userId)
  const actionable = actionableImsItems(inbox.items)
  if (!actionable.length) return { sent: false, reason: "no_pending" }

  const { data: user } = await supabase
    .from("users")
    .select("phone")
    .eq("id", userId)
    .maybeSingle()
  if (!user?.phone) return { sent: false, reason: "no_phone" }

  const totalItcAmount = actionable.reduce((s, inv) => s + inv.tax, 0)
  const inWindow = await isInSessionWindow(userId)

  if (inWindow) {
    await storeDigestPending(userId, actionable)
    const body = buildImsDigestMessage(actionable)
    await sendMessage({ phone: user.phone as string, body, userId })
    console.log(`[ims-whatsapp] free-form digest sent user=${userId} invoices=${actionable.length}`)
    return { sent: true, mode: "freeform" }
  }

  // Outside session window — send the approved template (no pending action stored yet;
  // the "LIST" reply from the user opens the window and stores it then).
  await sendImsDigestTemplate({
    phone: user.phone as string,
    invoiceCount: actionable.length,
    itcAmount: Math.max(0, totalItcAmount),
    userId,
  })
  console.log(`[ims-whatsapp] template digest sent user=${userId} invoices=${actionable.length} itc=${totalItcAmount}`)
  return { sent: true, mode: "template" }
}
