// Vendor GSTR-1 pre-deadline sweep — the "remind vendors BEFORE the 2B closes" loop.
//
// A vendor who hasn't filed an invoice can still get it into the owner's NEXT
// GSTR-2B by including it in their GSTR-1 due on the 11th (2B generates on the
// 14th). At 7 / 3 / 1 days before each month's 11th, for every at-risk vendor:
//
//   (a) VENDOR side — nudgeVendor() directly (immediate; vendors aren't subject
//       to the owner's send windows). All existing guardrails apply INSIDE
//       nudgeVendor: 7-day per-vendor rate limit, MAX 3 nudges, opt-out, stop
//       intents — so running this daily can never spam a vendor.
//   (b) OWNER side — enqueue a vendor_unfiled_predeadline event; the notify-drain
//       folds it into the daily brief ("I've reminded Sharma Traders — their
//       GSTR-1 closes in 3 days, ₹18,400 of your credit rides on it").
//
// Called by the daily vendor-escalate cron. Offset-gated: non-offset days no-op.

import { createServerClient } from "@/lib/supabase/server"
import { getVendors } from "@/lib/gst/vendors"
import { nudgeVendor } from "@/lib/gst/recovery"
import { enqueue } from "@/lib/notify/events"
import { istDaysUntil, fmtIstDate } from "@/lib/ist"
import { periodLabel } from "@/lib/gst/overview"

const PREDEADLINE_OFFSETS = new Set([7, 3, 1])

/** The next GSTR-1 filing deadline: the 11th at EOD IST (18:29:59 UTC) — this
 *  month's if still ahead, else next month's. Returns the instant plus the
 *  MMYYYY period that deadline files (the month before it). */
export function nextGstr1Deadline(now: Date = new Date()): { due: Date; period: string } {
  const y = now.getUTCFullYear(), m = now.getUTCMonth()
  let due = new Date(Date.UTC(y, m, 11, 18, 29, 59))
  if (now.getTime() > due.getTime()) due = new Date(Date.UTC(y, m + 1, 11, 18, 29, 59))
  const pm = due.getUTCMonth() === 0 ? 11 : due.getUTCMonth() - 1
  const py = due.getUTCMonth() === 0 ? due.getUTCFullYear() - 1 : due.getUTCFullYear()
  return { due, period: `${String(pm + 1).padStart(2, "0")}${py}` }
}

export interface PredeadlineReport {
  atOffset: boolean
  daysLeft: number
  users: number
  atRiskVendors: number
  nudged: number
  nudgeSkipped: number    // no phone / rate-limited / opted out / exhausted
  ownerEvents: number
}

export async function runVendorPredeadline(now: Date = new Date()): Promise<PredeadlineReport> {
  const { due, period } = nextGstr1Deadline(now)
  const daysLeft = istDaysUntil(due.toISOString(), now)
  const report: PredeadlineReport = {
    atOffset: PREDEADLINE_OFFSETS.has(daysLeft), daysLeft,
    users: 0, atRiskVendors: 0, nudged: 0, nudgeSkipped: 0, ownerEvents: 0,
  }
  if (!report.atOffset) return report

  const supabase = createServerClient()
  const { data: creds } = await supabase
    .from("gst_credentials")
    .select("user_id")
    .eq("status", "active")

  for (const c of creds ?? []) {
    const userId = c.user_id as string
    report.users++

    let view: Awaited<ReturnType<typeof getVendors>>
    try { view = await getVendors(userId) }
    catch (e) { console.error(`[vendor-predeadline] getVendors failed user=${userId}:`, e instanceof Error ? e.message : e); continue }

    const atRisk = view.vendors.filter((v) => v.status === "at_risk" && v.atRiskTax > 0)
    if (!atRisk.length) continue

    const { data: user } = await supabase
      .from("users").select("legal_name, name").eq("id", userId).maybeSingle()
    const yourLegalName = (user?.legal_name as string) || (user?.name as string) || "your business"

    for (const v of atRisk) {
      report.atRiskVendors++
      let nudged = false

      // (a) Vendor direct — only when we have an invoice to cite and a phone.
      // Every pacing rule lives inside nudgeVendor; a "skipped" here is normal.
      if (v.reprInvoiceNo && v.contact?.phone && !v.contact.optedOut) {
        try {
          const res = await nudgeVendor({
            userId,
            vendorGstin: v.gstin,
            vendorName: v.name,
            invoiceNo: v.reprInvoiceNo,
            invoiceDate: v.reprInvoiceDate ? fmtIstDate(v.reprInvoiceDate) : "recently",
            yourLegalName,
          })
          if (res.ok) { report.nudged++; nudged = true }
          else report.nudgeSkipped++
        } catch (e) {
          report.nudgeSkipped++
          console.error(`[vendor-predeadline] nudge failed user=${userId} vendor=${v.name}:`, e instanceof Error ? e.message : e)
        }
      } else {
        report.nudgeSkipped++
      }

      // (b) Owner brief event — one per (vendor, period, offset).
      await enqueue(userId, "vendor_unfiled_predeadline", {
        vendor: v.name,
        tax: v.atRiskTax,
        invoices: v.atRiskCount,
        daysLeft,
        deadline: due.toISOString(),
        periodLabel: periodLabel(period),
        nudged,
        hasPhone: !!v.contact?.phone,
      }, {
        dedupeKey: `vendor_unfiled:${userId}:${v.key}:${period}:${daysLeft}`,
        priority: daysLeft <= 1 ? "urgent" : "normal",
      })
      report.ownerEvents++
    }
  }

  console.log(
    `[vendor-predeadline] daysLeft=${daysLeft} users=${report.users} atRisk=${report.atRiskVendors} ` +
    `nudged=${report.nudged} skipped=${report.nudgeSkipped} ownerEvents=${report.ownerEvents}`,
  )
  return report
}
