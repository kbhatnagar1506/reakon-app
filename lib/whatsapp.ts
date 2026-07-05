import twilio from "twilio"
import { createServerClient } from "@/lib/supabase/server"

// export const runtime = "nodejs" required in all consuming routes

const client = twilio(
  process.env.TWILIO_API_KEY_SID,
  process.env.TWILIO_API_KEY_SECRET,
  { accountSid: process.env.TWILIO_ACCOUNT_SID }
)

const FROM = `whatsapp:${process.env.TWILIO_WHATSAPP_NUMBER}`

function e164(phone: string): string {
  // Accepts 10-digit or already-E164; strips leading + if needed for the prefix.
  if (phone.startsWith("+")) return phone
  return `+91${phone.replace(/\s/g, "")}`
}

function waAddress(phone: string): string {
  return `whatsapp:${e164(phone)}`
}

function stripWaPrefix(addr: string): string {
  return addr.replace(/^whatsapp:/i, "")
}

async function logOutbound(opts: {
  userId?: string | null
  waPhone: string
  twilioSid: string
  messageType: "text" | "template" | "media"
  body?: string | null
  templateSid?: string | null
  templateVariables?: Record<string, string> | null  // pass REDACTED or null for OTP sends
  status: "queued" | "sent" | "failed"
  errorCode?: number | null
  errorMessage?: string | null
  numMedia?: number
  rawPayload?: Record<string, unknown> | null
}) {
  const supabase = createServerClient()
  const now = new Date().toISOString()
  await supabase.from("whatsapp_messages").insert({
    direction: "outbound",
    user_id: opts.userId ?? null,
    wa_phone: opts.waPhone,
    twilio_sid: opts.twilioSid,
    message_type: opts.messageType,
    body: opts.body ?? null,
    template_sid: opts.templateSid ?? null,
    template_variables: opts.templateVariables ?? null,
    num_media: opts.numMedia ?? 0,
    status: opts.status,
    error_code: opts.errorCode ?? null,
    error_message: opts.errorMessage ?? null,
    queued_at: now,
    raw_payload: opts.rawPayload ?? null,
  })
}

/** Send the WhatsApp OTP template and log the outbound message with the OTP redacted. */
export async function sendOtpTemplate(opts: {
  phone: string
  code: string   // plaintext — sent to user but NEVER stored
  userId?: string | null
}): Promise<string> {
  const to = waAddress(opts.phone)
  const msg = await client.messages.create({
    from: FROM,
    to,
    contentSid: process.env.TWILIO_CONTENT_TEMPLATE_SID,
    contentVariables: JSON.stringify({ "1": opts.code }),
  } as Parameters<typeof client.messages.create>[0])

  console.log(`[sendOtpTemplate] to=${to} sid=${msg.sid} status=${msg.status} errorCode=${msg.errorCode ?? "none"} errorMsg=${msg.errorMessage ?? "none"}`)

  await logOutbound({
    userId: opts.userId,
    waPhone: e164(opts.phone),
    twilioSid: msg.sid,
    messageType: "template",
    templateSid: process.env.TWILIO_CONTENT_TEMPLATE_SID ?? null,
    templateVariables: { "1": "******" },  // OTP redacted — CHECK constraint also rejects plaintext 6-digit
    status: "queued",
    rawPayload: { sid: msg.sid, status: msg.status }, // no contentVariables
  })

  return msg.sid
}

// Approved WhatsApp Utility template "vendormessage" — the vendor-filing reminder.
// Content SID is not a secret; env override lets us swap templates without a deploy.
const VENDOR_REMINDER_SID = process.env.TWILIO_VENDOR_REMINDER_SID ?? "HX9b9bb3c924986e20aef614c35c1ab81a"

/**
 * Send the approved vendor-filing-reminder template to a supplier.
 * {{1}} vendor name · {{2}} your legal name · {{3}} invoice no · {{4}} invoice date.
 * Caller is responsible for opt-out/suppression + rate-limit checks before calling.
 */
export async function sendVendorReminder(opts: {
  phone: string
  vendorName: string
  yourLegalName: string
  invoiceNo: string
  invoiceDate: string   // pre-formatted, e.g. "12 May 2026" (matches the approved sample)
  userId?: string | null
}): Promise<string> {
  const to = waAddress(opts.phone)
  const vars = { "1": opts.vendorName, "2": opts.yourLegalName, "3": opts.invoiceNo, "4": opts.invoiceDate }
  const msg = await client.messages.create({
    from: FROM,
    to,
    contentSid: VENDOR_REMINDER_SID,
    contentVariables: JSON.stringify(vars),
  } as Parameters<typeof client.messages.create>[0])

  console.log(`[sendVendorReminder] to=${to} sid=${msg.sid} status=${msg.status} errorCode=${msg.errorCode ?? "none"} errorMsg=${msg.errorMessage ?? "none"}`)

  await logOutbound({
    userId: opts.userId,
    waPhone: e164(opts.phone),
    twilioSid: msg.sid,
    messageType: "template",
    templateSid: VENDOR_REMINDER_SID,
    templateVariables: vars,
    status: "queued",
    rawPayload: { sid: msg.sid, status: msg.status },
  })

  return msg.sid
}

// Approved WhatsApp Utility template "vendor_reply_alert" — notifies the account
// owner when a nudged vendor replies. Template (not free-form) so it delivers
// regardless of the 24h session window.
const VENDOR_REPLY_ALERT_SID = process.env.TWILIO_VENDOR_REPLY_ALERT_SID ?? "HX2fa24fb9a9127a4a346a813e509759b6"

/**
 * Alert the account owner that a vendor replied to a reminder.
 * {{1}} vendor name · {{2}} the AI's read (must be non-empty).
 */
export async function sendOwnerReplyAlert(opts: {
  phone: string
  vendorName: string
  detail: string
  userId?: string | null
}): Promise<string> {
  const to = waAddress(opts.phone)
  const vars = { "1": opts.vendorName, "2": opts.detail }
  const msg = await client.messages.create({
    from: FROM,
    to,
    contentSid: VENDOR_REPLY_ALERT_SID,
    contentVariables: JSON.stringify(vars),
  } as Parameters<typeof client.messages.create>[0])

  console.log(`[sendOwnerReplyAlert] to=${to} sid=${msg.sid} status=${msg.status} errorCode=${msg.errorCode ?? "none"}`)

  await logOutbound({
    userId: opts.userId,
    waPhone: e164(opts.phone),
    twilioSid: msg.sid,
    messageType: "template",
    templateSid: VENDOR_REPLY_ALERT_SID,
    templateVariables: vars,
    status: "queued",
    rawPayload: { sid: msg.sid, status: msg.status },
  })

  return msg.sid
}

// Approved IMS digest template — notifies the account owner about pending IMS
// invoices regardless of the 24h session window.
// Body: 🧾 {{1}} IMS invoice(s) need your decision — ₹{{2}} ITC at stake.
// {{1}} = count (e.g. "5") · {{2}} = amount WITHOUT ₹ prefix (template provides it)
const IMS_DIGEST_SID = process.env.TWILIO_IMS_DIGEST_SID ?? "HX10207a45d3c3cb42ef462fe4a0f201a4"

export async function sendImsDigestTemplate(opts: {
  phone: string
  invoiceCount: number
  itcAmount: number   // raw number — formatted internally
  userId?: string | null
}): Promise<string> {
  const to = waAddress(opts.phone)
  // Template already has ₹ before {{2}}, so pass just the number with commas.
  const amountStr = opts.itcAmount.toLocaleString("en-IN", { maximumFractionDigits: 0 })
  const vars = { "1": String(opts.invoiceCount), "2": amountStr }
  const msg = await client.messages.create({
    from: FROM,
    to,
    contentSid: IMS_DIGEST_SID,
    contentVariables: JSON.stringify(vars),
  } as Parameters<typeof client.messages.create>[0])

  console.log(`[sendImsDigestTemplate] to=${to} sid=${msg.sid} status=${msg.status} errorCode=${msg.errorCode ?? "none"}`)

  await logOutbound({
    userId: opts.userId,
    waPhone: e164(opts.phone),
    twilioSid: msg.sid,
    messageType: "template",
    templateSid: IMS_DIGEST_SID,
    templateVariables: vars,
    status: "queued",
    rawPayload: { sid: msg.sid, status: msg.status },
  })

  return msg.sid
}

// Approved WhatsApp Utility template "reakon_deadline_reminder" — a single upcoming
// GST deadline for the account owner, delivered regardless of the 24h window.
// Body: ⏰ Reakon deadline reminder \n\n {{1}} is due {{2}}. \n\n {{3}} \n\n Sort it now: https://app.reakon.in
// {{1}} = subject ("Your GSTR-3B for May 2026") · {{2}} = timing ("in 3 days — 20 Jun 2026") · {{3}} = why
const DEADLINE_REMINDER_SID = process.env.TWILIO_DEADLINE_REMINDER_SID ?? ""

export async function sendDeadlineReminder(opts: {
  phone: string
  subject: string
  timing: string
  why: string
  userId?: string | null
}): Promise<string> {
  const to = waAddress(opts.phone)
  const vars = { "1": opts.subject, "2": opts.timing, "3": opts.why }
  const msg = await client.messages.create({
    from: FROM,
    to,
    contentSid: DEADLINE_REMINDER_SID,
    contentVariables: JSON.stringify(vars),
  } as Parameters<typeof client.messages.create>[0])

  console.log(`[sendDeadlineReminder] to=${to} sid=${msg.sid} status=${msg.status} errorCode=${msg.errorCode ?? "none"}`)

  await logOutbound({
    userId: opts.userId, waPhone: e164(opts.phone), twilioSid: msg.sid,
    messageType: "template", templateSid: DEADLINE_REMINDER_SID, templateVariables: vars,
    status: "queued", rawPayload: { sid: msg.sid, status: msg.status },
  })
  return msg.sid
}

// Approved WhatsApp Utility template "reakon_deadline_digest" — 2+ clustered GST
// deadlines for the account owner, delivered regardless of the 24h window.
// Body: ⏰ Reakon: {{1}} GST deadlines need you \n\n {{2}} \n\n See them all: https://app.reakon.in/dashboard/deadlines
// {{1}} = count · {{2}} = one-line summary ("Soonest: GSTR-3B for May 2026, due in 3 days. ₹1,20,000 of ITC at stake.")
const DEADLINE_DIGEST_SID = process.env.TWILIO_DEADLINE_DIGEST_SID ?? ""

export async function sendDeadlineDigestTemplate(opts: {
  phone: string
  count: number
  summary: string
  userId?: string | null
}): Promise<string> {
  const to = waAddress(opts.phone)
  const vars = { "1": String(opts.count), "2": opts.summary }
  const msg = await client.messages.create({
    from: FROM,
    to,
    contentSid: DEADLINE_DIGEST_SID,
    contentVariables: JSON.stringify(vars),
  } as Parameters<typeof client.messages.create>[0])

  console.log(`[sendDeadlineDigest] to=${to} sid=${msg.sid} status=${msg.status} errorCode=${msg.errorCode ?? "none"}`)

  await logOutbound({
    userId: opts.userId, waPhone: e164(opts.phone), twilioSid: msg.sid,
    messageType: "template", templateSid: DEADLINE_DIGEST_SID, templateVariables: vars,
    status: "queued", rawPayload: { sid: msg.sid, status: msg.status },
  })
  return msg.sid
}

/** Send a plain text or media message (e.g. welcome message with image). */
export async function sendMessage(opts: {
  phone: string
  body: string
  mediaUrl?: string[]
  userId?: string | null
}): Promise<string> {
  const to = waAddress(opts.phone)
  const msg = await client.messages.create({
    from: FROM,
    to,
    body: opts.body,
    ...(opts.mediaUrl?.length ? { mediaUrl: opts.mediaUrl } : {}),
  })

  await logOutbound({
    userId: opts.userId,
    waPhone: e164(opts.phone),
    twilioSid: msg.sid,
    messageType: opts.mediaUrl?.length ? "media" : "text",
    body: opts.body,
    numMedia: opts.mediaUrl?.length ?? 0,
    status: "queued",
    rawPayload: { sid: msg.sid, status: msg.status },
  })

  return msg.sid
}

/** Insert a row for an inbound message received from Twilio webhook. */
export async function logInbound(opts: {
  twilioSid: string
  fromPhone: string   // raw Twilio From (whatsapp:+91...)
  body?: string | null
  numMedia?: number
  userId?: string | null
  rawPayload?: Record<string, unknown> | null
}): Promise<string> {
  const supabase = createServerClient()
  const waPhone = stripWaPrefix(opts.fromPhone)
  const now = new Date().toISOString()

  const { data, error } = await supabase
    .from("whatsapp_messages")
    .insert({
      direction: "inbound",
      user_id: opts.userId ?? null,
      wa_phone: waPhone,
      twilio_sid: opts.twilioSid,
      conversation_key: waPhone,
      message_type: (opts.numMedia ?? 0) > 0 ? "media" : "text",
      body: opts.body ?? null,
      num_media: opts.numMedia ?? 0,
      status: "received",
      received_at: now,
      raw_payload: opts.rawPayload ?? null,
    })
    .select("id")
    .single()

  if (error) throw new Error(`logInbound insert failed: ${error.message}`)
  return data.id
}

/** Apply a Twilio status-callback update to an existing outbound message row. */
export async function applyStatusCallback(opts: {
  twilioSid: string
  status: string
  errorCode?: number | null
  errorMessage?: string | null
}): Promise<void> {
  const supabase = createServerClient()
  const { status, twilioSid, errorCode, errorMessage } = opts
  const now = new Date().toISOString()

  const update: Record<string, unknown> = {
    status: mapTwilioStatus(status),
    error_code: errorCode ?? null,
    error_message: errorMessage ?? null,
  }

  if (status === "sent")      update.sent_at      = now
  if (status === "delivered") update.delivered_at  = now
  if (status === "read")      update.read_at       = now

  await supabase.from("whatsapp_messages").update(update).eq("twilio_sid", twilioSid)
}

function mapTwilioStatus(s: string): "queued" | "sent" | "delivered" | "read" | "failed" | "received" {
  const map: Record<string, "queued" | "sent" | "delivered" | "read" | "failed" | "received"> = {
    queued: "queued", sending: "queued", accepted: "queued",
    sent: "sent", delivered: "delivered", read: "read",
    failed: "failed", undelivered: "failed",
  }
  return map[s] ?? "queued"
}
