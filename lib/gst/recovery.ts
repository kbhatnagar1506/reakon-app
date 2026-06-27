// Vendor recovery loop — nudge a non-filing vendor over WhatsApp so the credit
// they're holding up lands in your 2B. User-triggered (the Vendors-page button);
// nothing here sends without an explicit action. Opt-out + rate-limit live here so
// every send path is compliant by construction.

import { createServerClient } from "@/lib/supabase/server"
import { normGstin } from "@/lib/gemini"
import { sendVendorReminder } from "@/lib/whatsapp"
import { upsertVendorContact } from "@/lib/gst/vendors"

// Don't re-nudge the same vendor inside this window (anti-spam + WhatsApp quality).
const RATE_LIMIT_DAYS = 7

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
