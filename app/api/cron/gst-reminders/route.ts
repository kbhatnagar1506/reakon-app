export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { maybeSendDeadlineReminders } from "@/lib/gst/reminders"

// Daily deadline PRODUCER: for every live GST session, enqueue notification
// events for deadlines EXACTLY 7 / 3 / 1 / 0 days from due. The notify-drain
// bundles + sends them inside the allowed IST windows — this cron never sends.
// IMS is handled separately by gst-ims. No GSP calls — reads the deadline engine.
//
// Schedule on Heroku Scheduler as ONE daily job (any hour — sending is windowed
// by the drain, not by this producer):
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

  const report = { users: 0, enqueuedUsers: 0, events: 0, skipped: 0, failed: 0 }
  const results: Array<Record<string, unknown>> = []

  for (const c of creds ?? []) {
    const userId = c.user_id as string
    report.users++
    try {
      const r = await maybeSendDeadlineReminders(userId, now)
      if (r.sent) {
        report.enqueuedUsers++
        report.events += r.count ?? 0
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
    { job_name: "gst-reminders", last_run_at: new Date().toISOString(), rows_affected: report.events },
    { onConflict: "job_name" },
  )

  console.log(
    `[cron/gst-reminders] users=${report.users} enqueued=${report.events} events ` +
    `for ${report.enqueuedUsers} users, skipped=${report.skipped} failed=${report.failed} in ${Date.now() - t0}ms`,
  )
  return NextResponse.json({ ok: true, report, results })
}
