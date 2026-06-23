export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { sync2aForUser } from "@/lib/gst/sync2a"
import { GstError } from "@/lib/gst/errors"

// DAILY GSTR-2A refresh. 2A is the live, during-the-month inward view that updates
// as vendors file their GSTR-1 — so unlike 2B (static after the 14th, refreshed
// monthly), it's pulled every day for the current + previous period. Cheap: 2 GSP
// calls/user/run.
//
// Schedule on Heroku Scheduler as ONE daily job:
//   pnpm gst-2a
// which POSTs here with the CRON_SECRET. Idempotent (upserts the live row).
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const supabase = createServerClient()
  const t0 = Date.now()
  const { data: creds } = await supabase.from("gst_credentials").select("user_id").eq("status", "active")

  const report = { users: 0, ok: 0, failed: 0, docs: 0 }
  const results: Array<Record<string, unknown>> = []

  for (const c of creds ?? []) {
    const userId = c.user_id as string
    report.users++
    try {
      const r = await sync2aForUser(userId)
      report.ok++
      const docs = r.periods.reduce((s, p) => s + (p.docs ?? 0), 0)
      report.docs += docs
      results.push({ userId, periods: r.periods })
    } catch (e) {
      report.failed++
      const msg = e instanceof GstError ? `${e.kind}: ${e.message}` : e instanceof Error ? e.message : String(e)
      console.error(`[cron/gst-2a] user=${userId} failed:`, msg)
      results.push({ userId, error: msg })
    }
  }

  await supabase.from("cron_heartbeat").upsert(
    { job_name: "gst-2a", last_run_at: new Date().toISOString(), rows_affected: report.docs },
    { onConflict: "job_name" },
  )

  console.log(`[cron/gst-2a] users=${report.users} ok=${report.ok} failed=${report.failed} docs=${report.docs} in ${Date.now() - t0}ms`)
  return NextResponse.json({ ok: true, report, results })
}
