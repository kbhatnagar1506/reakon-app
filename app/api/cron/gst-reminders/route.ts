export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { maybeSendDeadlineReminders } from "@/lib/gst/reminders"

// Daily deadline reminders: for every live GST session, WhatsApp the owner about
// their GST deadlines that are EXACTLY 7 / 3 / 1 / 0 days from due (in-window =
// free-form, out-of-window = approved template; single vs digest for 2+). IMS is
// handled separately by gst-ims. No GSP calls — reads the local deadline engine.
//
// Schedule on Heroku Scheduler as ONE daily job, at a civil IST hour (reminders
// should land in the morning, not the middle of the night). e.g. 03:30 UTC = 09:00 IST:
//   pnpm gst-reminders
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const supabase = createServerClient()
  const t0 = Date.now()
  const now = new Date()

  const { data: creds } = await supabase
    .from("gst_credentials")
    .select("user_id")
    .eq("status", "active")

  const report = { users: 0, sent: 0, freeform: 0, reminder: 0, digest: 0, skipped: 0, failed: 0 }
  const results: Array<Record<string, unknown>> = []

  for (const c of creds ?? []) {
    const userId = c.user_id as string
    report.users++
    try {
      const r = await maybeSendDeadlineReminders(userId, now)
      if (r.sent) {
        report.sent++
        if (r.mode) report[r.mode]++
      } else {
        report.skipped++
      }
      results.push({ userId, ...r })
    } catch (e) {
      report.failed++
      const msg = e instanceof Error ? e.message : String(e)
      console.error(`[cron/gst-reminders] user=${userId} failed:`, msg)
      results.push({ userId, error: msg })
    }
  }

  await supabase.from("cron_heartbeat").upsert(
    { job_name: "gst-reminders", last_run_at: new Date().toISOString(), rows_affected: report.sent },
    { onConflict: "job_name" },
  )

  console.log(
    `[cron/gst-reminders] users=${report.users} sent=${report.sent} ` +
    `(freeform=${report.freeform} reminder=${report.reminder} digest=${report.digest}) ` +
    `skipped=${report.skipped} failed=${report.failed} in ${Date.now() - t0}ms`,
  )
  return NextResponse.json({ ok: true, report, results })
}
