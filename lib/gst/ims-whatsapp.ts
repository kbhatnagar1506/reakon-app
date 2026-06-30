// IMS-over-WhatsApp — after the daily IMS sync, notify the account owner about
// invoices that still need an Accept / Reject / Pending decision.
//
// Sends free-form (not a template) so it ONLY fires when the user is inside
// their 24h WhatsApp session window (they texted us in the last 23h). Outside
// that window the notification is skipped — the dashboard is the fallback.
// The pending action is stored with a 24h TTL so the user has time to reply.

import { createServerClient } from "@/lib/supabase/server"
import { sendMessage } from "@/lib/whatsapp"
import { setPendingAction, IMS_REVIEW_TTL_MS } from "@/lib/followups/state"
import { inr } from "@/lib/format"

interface PendingInvoice {
  id: string
  supplier_name: string | null
  doc_number: string | null
  igst: number | null
  cgst: number | null
  sgst: number | null
}

export function totalItc(inv: PendingInvoice): number {
  return (inv.igst ?? 0) + (inv.cgst ?? 0) + (inv.sgst ?? 0)
}

export function buildImsDigestMessage(invoices: PendingInvoice[]): string {
  const total = invoices.reduce((s, inv) => s + totalItc(inv), 0)
  const lines: string[] = []
  const shown = invoices.slice(0, 10)
  const overflow = invoices.length - shown.length

  if (invoices.length === 1) {
    const inv = invoices[0]
    lines.push(`🧾 IMS — 1 invoice needs your decision`)
    lines.push(``)
    lines.push(`1. ${inv.supplier_name ?? "Unknown vendor"} · ${inr(totalItc(inv))} · ${inv.doc_number ?? "–"}`)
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
      lines.push(`${i + 1}. ${inv.supplier_name ?? "Unknown"} · ${inr(totalItc(inv))} · ${inv.doc_number ?? "–"}`)
    })
    if (overflow > 0) lines.push(`… +${overflow} more (open the dashboard for the full list)`)
    lines.push(``)
    lines.push(`Reply:`)
    lines.push(`A — accept ALL`)
    lines.push(`R — reject ALL`)
    lines.push(`P — pend ALL`)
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

/**
 * Build + store the IMS digest for a user, returning the message body.
 * Used for on-demand "LIST" / "IMS" replies — no session-window check needed
 * since the user just texted us (they are in the window).
 * Returns a "you're all caught up" string when nothing is pending.
 */
export async function buildImsDigestForUser(userId: string): Promise<string> {
  const supabase = createServerClient()

  const { data: invoices } = await supabase
    .from("ims_invoices")
    .select("id, supplier_name, doc_number, igst, cgst, sgst")
    .eq("user_id", userId)
    .eq("portal_status", "no_action")
    .order("created_at", { ascending: false })
    .limit(20)

  if (!invoices?.length) return "You're all caught up — no pending IMS invoices right now. ✅"

  const typedInvoices = invoices as PendingInvoice[]
  const indexedInvoices = typedInvoices.map((inv, i) => ({
    n: i + 1,
    id: inv.id,
    name: inv.supplier_name ?? "Unknown",
    itc: totalItc(inv),
  }))

  await setPendingAction(userId, {
    action_type: "ims_review",
    document_id: null,
    payload: { invoices: indexedInvoices },
    ttlMs: IMS_REVIEW_TTL_MS,
  })

  return buildImsDigestMessage(typedInvoices)
}

/**
 * After an IMS sync, notify the user about invoices still needing a decision.
 * No-ops when: no pending invoices, user outside the 24h session window, or no phone.
 */
export async function maybeSendImsDigest(userId: string): Promise<{ sent: boolean; reason?: string }> {
  const supabase = createServerClient()

  const { data: invoices } = await supabase
    .from("ims_invoices")
    .select("id, supplier_name, doc_number, igst, cgst, sgst")
    .eq("user_id", userId)
    .eq("portal_status", "no_action")
    .order("created_at", { ascending: false })
    .limit(20)

  if (!invoices?.length) return { sent: false, reason: "no_pending" }

  const inWindow = await isInSessionWindow(userId)
  if (!inWindow) return { sent: false, reason: "outside_session_window" }

  const { data: user } = await supabase
    .from("users")
    .select("phone")
    .eq("id", userId)
    .maybeSingle()
  if (!user?.phone) return { sent: false, reason: "no_phone" }

  const typedInvoices = invoices as PendingInvoice[]

  // Store a numbered index in the payload so replies can reference invoices by position.
  const indexedInvoices = typedInvoices.map((inv, i) => ({
    n: i + 1,
    id: inv.id,
    name: inv.supplier_name ?? "Unknown",
    itc: totalItc(inv),
  }))

  await setPendingAction(userId, {
    action_type: "ims_review",
    document_id: null,
    payload: { invoices: indexedInvoices },
    ttlMs: IMS_REVIEW_TTL_MS,
  })

  const body = buildImsDigestMessage(typedInvoices)
  await sendMessage({ phone: user.phone as string, body, userId })
  console.log(`[ims-whatsapp] digest sent user=${userId} invoices=${invoices.length}`)
  return { sent: true }
}
