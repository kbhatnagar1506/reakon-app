// Vendor recovery loop — nudge a non-filing vendor over WhatsApp so the credit
// they're holding up lands in your 2B. User-triggered (the Vendors-page button);
// nothing here sends without an explicit action. Opt-out + rate-limit live here so
// every send path is compliant by construction.

import { createServerClient } from "@/lib/supabase/server"
import { normGstin, classifyVendorReply } from "@/lib/gemini"
import { sendVendorReminder, sendMessage, sendOwnerReplyAlert } from "@/lib/whatsapp"
import { upsertVendorContact, getVendors, vendorKey } from "@/lib/gst/vendors"
import { enqueue } from "@/lib/notify/events"

// Don't re-nudge the same vendor inside this window (anti-spam + WhatsApp quality).
const RATE_LIMIT_DAYS = 7

// Escalation stops after this many total reminders (manual first nudge = 1).
const MAX_NUDGES = 3

// Reply intents where continued nudging is counterproductive — the vendor either
// says it's done or is actively disputing (needs a human, not another reminder).
const STOP_INTENTS = new Set(["filed", "dispute"])

export type NudgeResult =
  | { ok: true; sid: string }
  | { ok: false; reason: "not_found" | "no_phone" | "opted_out" | "rate_limited" }

/**
 * Send the approved filing-reminder to one vendor. If `phone` is supplied (the user
 * just added it), capture it first. Enforces opt-out + the 7-day rate limit, then
 * records last_nudged_at / nudge_count.
 */
export async function nudgeVendor(opts: {
  userId: string
  vendorGstin: string | null
  vendorName: string
  phone?: string | null
  invoiceNo: string
  invoiceDate: string      // pre-formatted, e.g. "12 May 2026"
  yourLegalName: string
}): Promise<NudgeResult> {
  const supabase = createServerClient()
  const gstin = opts.vendorGstin ? (normGstin(opts.vendorGstin) ?? opts.vendorGstin) : null

  if (opts.phone) {
    await upsertVendorContact({
      userId: opts.userId,
      vendorGstin: opts.vendorGstin,
      vendorName: opts.vendorName,
      phone: opts.phone,
      source: "user",
    })
  }

  let sel = supabase
    .from("vendor_contacts")
    .select("id, phone, opted_out, last_nudged_at, nudge_count")
    .eq("user_id", opts.userId)
  sel = gstin ? sel.eq("vendor_gstin", gstin) : sel.is("vendor_gstin", null).eq("vendor_name", opts.vendorName)
  const { data: c } = await sel.maybeSingle()

  if (!c) return { ok: false, reason: "not_found" }
  if (!c.phone) return { ok: false, reason: "no_phone" }
  if (c.opted_out) return { ok: false, reason: "opted_out" }
  if (c.last_nudged_at && Date.now() - new Date(c.last_nudged_at as string).getTime() < RATE_LIMIT_DAYS * 86_400_000) {
    return { ok: false, reason: "rate_limited" }
  }

  const sid = await sendVendorReminder({
    phone: c.phone as string,
    vendorName: opts.vendorName,
    yourLegalName: opts.yourLegalName,
    invoiceNo: opts.invoiceNo,
    invoiceDate: opts.invoiceDate,
    userId: opts.userId,
  })

  await supabase
    .from("vendor_contacts")
    .update({ last_nudged_at: new Date().toISOString(), nudge_count: (Number(c.nudge_count) || 0) + 1 })
    .eq("id", c.id as string)

  console.log(`[nudgeVendor] user=${opts.userId} vendor=${gstin ?? opts.vendorName} sid=${sid}`)
  return { ok: true, sid }
}

/**
 * Handle an inbound WhatsApp message that came from a VENDOR we nudged (not a
 * registered user). Called from the inbound webhook before the signup gate.
 * - Deterministic STOP/opt-out → suppress (compliance; never AI-decided).
 * - Otherwise the AI reads the reply (filed / will-file / dispute) and the
 *   account owner gets pinged with the vendor's words. The vendor is acked
 *   (free-form is allowed within 24h of their inbound).
 * Returns { handled:false } when the sender isn't a known vendor, so the
 * webhook falls through to its normal flow.
 */
export async function handleVendorReply(opts: { fromWaPhone: string; body: string | null }): Promise<{ handled: boolean }> {
  const digits = opts.fromWaPhone.replace(/\D/g, "").slice(-10)
  if (digits.length < 10) return { handled: false }

  const supabase = createServerClient()
  const { data: contacts } = await supabase
    .from("vendor_contacts")
    .select("id, user_id, vendor_name, phone, opted_out, last_nudged_at")
    .not("phone", "is", null)
  // The same vendor phone can exist under MULTIPLE users (shared supplier).
  // Collect every matching row: opt-out must suppress across all tenants, and
  // reply intel should reach every owner who tracks this vendor.
  const matches = (contacts ?? []).filter((c) => String(c.phone).replace(/\D/g, "").slice(-10) === digits)
  if (!matches.length) return { handled: false }
  // Primary = the contact most recently nudged (the reply is almost certainly to
  // that reminder); used for the ack/name only.
  const vc = [...matches].sort((a, b) =>
    new Date((b.last_nudged_at as string) ?? 0).getTime() - new Date((a.last_nudged_at as string) ?? 0).getTime(),
  )[0]

  const body = (opts.body ?? "").trim()

  // Deterministic opt-out — compliance, never left to the model. One STOP from
  // this phone suppresses reminders from EVERY tenant (it's the same sender
  // number the vendor opted out of, regardless of whose behalf we messaged on).
  if (/^\s*(stop|unsubscribe|opt[\s-]?out|do ?not|don'?t)\b/i.test(body)) {
    await supabase.from("vendor_contacts")
      .update({ opted_out: true, opted_out_at: new Date().toISOString() })
      .in("id", matches.map((m) => m.id as string))
    try { await sendMessage({ phone: String(vc.phone), body: "Done — you won't receive any more reminders from Reakon. Thank you." }) } catch { /* best-effort */ }
    console.log(`[handleVendorReply] opt-out phone=…${digits.slice(-4)} across ${matches.length} contact row(s)`)
    return { handled: true }
  }
  if (matches.every((m) => m.opted_out)) return { handled: true } // fully suppressed — stay quiet

  const cls = body ? await classifyVendorReply(body) : { intent: "other" as const, summary: "" }

  const detail =
    cls.intent === "filed" ? "they say it's already filed"
    : cls.intent === "will_file" ? "they say they'll file it soon"
    : cls.intent === "dispute" ? "they're disputing it — worth a look"
    : (cls.summary || "tap to read their reply")

  // Ping EVERY (non-opted-out) owner tracking this vendor, and persist the reply
  // on each of their contact rows — the vendor's answer is the same fact for all.
  const active = matches.filter((m) => !m.opted_out)
  for (const m of active) {
    const { data: owner } = await supabase.from("users").select("phone").eq("id", m.user_id as string).maybeSingle()
    if (owner?.phone) {
      const vendorName = m.vendor_name ?? "A vendor"
      try {
        // Approved template → delivers regardless of the owner's 24h session window.
        await sendOwnerReplyAlert({ phone: String(owner.phone), vendorName, detail, userId: m.user_id as string })
      } catch {
        // Template not approved yet / send failed → free-form fallback (delivers within 24h).
        try {
          await sendMessage({
            phone: String(owner.phone),
            userId: m.user_id as string,
            body: `📩 ${vendorName} replied to your GST reminder:\n\n"${body}"\n\n${detail}`,
          })
        } catch { /* best-effort */ }
      }

      // Audit-only outbox entry (pre-marked sent, no batch_id → never counts
      // against the daily proactive cap): the agent's get_notification_log and
      // "what did you tell me?" queries see the reactive alert alongside briefs.
      void enqueue(m.user_id as string, "vendor_replied", {
        vendor: m.vendor_name ?? "A vendor",
        intent: cls.intent ?? null,
        detail,
      }, {
        dedupeKey: `vendor_replied:${m.user_id}:${opts.fromWaPhone}:${Date.now()}`,
        preSent: true,
      })
    }

    // Persist the reply so it surfaces in the Vendors dashboard.
    try {
      await supabase.from("vendor_contacts").update({
        last_reply: body.slice(0, 500),
        last_reply_at: new Date().toISOString(),
        reply_intent: cls.intent,
      }).eq("id", m.id)
    } catch { /* columns may not exist yet — ignore until migration applied */ }
  }

  // Acknowledge the vendor (once).
  try { await sendMessage({ phone: String(vc.phone), body: "Thanks, noted — we've passed this on. 🙏" }) } catch { /* best-effort */ }

  console.log(`[handleVendorReply] phone=…${digits.slice(-4)} intent=${cls.intent} owners=${active.length}`)
  return { handled: true }
}

// ---- Escalation ------------------------------------------------------------

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** ISO/date string → "12 May 2026" (matches the approved reminder template sample). */
function fmtReminderDate(s: string | null): string {
  if (!s) return ""
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return `${Number(m[3])} ${MON[Number(m[2]) - 1]} ${m[1]}`
  const d = new Date(s)
  return isNaN(d.getTime()) ? "" : `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`
}

export interface EscalationReport {
  users: number
  eligible: number       // contacts that qualified for a re-nudge
  reNudged: number       // reminders actually sent
  resolved: number       // vendors whose credit landed since last nudge (no re-nudge)
  exhausted: number      // contacts already at MAX_NUDGES (given up)
  skipped: number        // rate-limited / opted-out / no repr invoice
}

/**
 * Daily escalation pass. Re-nudges vendors who were reminded 7+ days ago and are
 * still holding up credit, up to MAX_NUDGES total. Stops when: the credit landed
 * (vendor no longer at-risk), the vendor said they filed / is disputing, or the
 * cap is reached. Runs off vendor_contacts state + fresh reconciliation — no new
 * schema. Safe to run daily; the 7-day per-vendor rate limit paces the sends.
 */
export async function escalateNudges(): Promise<EscalationReport> {
  const supabase = createServerClient()
  const report: EscalationReport = { users: 0, eligible: 0, reNudged: 0, resolved: 0, exhausted: 0, skipped: 0 }

  const cutoff = new Date(Date.now() - RATE_LIMIT_DAYS * 86_400_000).toISOString()

  // Contacts that already had at least one nudge and are due for the next one.
  const { data: contacts } = await supabase
    .from("vendor_contacts")
    .select("id, user_id, vendor_gstin, vendor_name, phone, opted_out, last_nudged_at, nudge_count, reply_intent")
    .gte("nudge_count", 1)
    .eq("opted_out", false)
    .not("phone", "is", null)
    .lte("last_nudged_at", cutoff)

  if (!contacts?.length) return report

  // Group eligible contacts by user so we only build each vendor view once.
  const byUser = new Map<string, typeof contacts>()
  for (const c of contacts) {
    const intent = (c.reply_intent as string) ?? null
    if (intent && STOP_INTENTS.has(intent)) { report.skipped++; continue }
    if (Number(c.nudge_count) >= MAX_NUDGES) { report.exhausted++; continue }
    const uid = c.user_id as string
    if (!byUser.has(uid)) byUser.set(uid, [])
    byUser.get(uid)!.push(c)
  }

  for (const [userId, userContacts] of byUser) {
    report.users++

    // Legal name for the "on behalf of {{2}}" template slot.
    const { data: user } = await supabase
      .from("users")
      .select("legal_name, name")
      .eq("id", userId)
      .maybeSingle()
    const yourLegalName = (user?.legal_name as string) || (user?.name as string) || "your business"

    // Fresh reconciliation view → which vendors are STILL at risk, with a repr invoice.
    let atRiskByKey: Map<string, { reprInvoiceNo: string | null; reprInvoiceDate: string | null }>
    try {
      const view = await getVendors(userId)
      atRiskByKey = new Map(
        view.vendors
          .filter((v) => v.status === "at_risk" && v.reprInvoiceNo)
          .map((v) => [v.key, { reprInvoiceNo: v.reprInvoiceNo, reprInvoiceDate: v.reprInvoiceDate }]),
      )
    } catch (e) {
      console.error(`[escalateNudges] getVendors failed user=${userId}:`, e instanceof Error ? e.message : e)
      continue
    }

    for (const c of userContacts) {
      report.eligible++
      const key = vendorKey((c.vendor_gstin as string) ?? null, (c.vendor_name as string) ?? "")
      const atRisk = atRiskByKey.get(key)
      if (!atRisk) { report.resolved++; continue }   // credit landed since last nudge — leave them be

      const res = await nudgeVendor({
        userId,
        vendorGstin: (c.vendor_gstin as string) ?? null,
        vendorName: (c.vendor_name as string) ?? "Vendor",
        invoiceNo: atRisk.reprInvoiceNo!,
        invoiceDate: fmtReminderDate(atRisk.reprInvoiceDate),
        yourLegalName,
      })
      if (res.ok) report.reNudged++
      else report.skipped++
    }
  }

  console.log(
    `[escalateNudges] users=${report.users} eligible=${report.eligible} reNudged=${report.reNudged} ` +
    `resolved=${report.resolved} exhausted=${report.exhausted} skipped=${report.skipped}`,
  )
  return report
}
