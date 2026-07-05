export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { reconcileForUser } from "@/lib/gst/reconcile"

// Daily bill↔2B/2A reconciliation for every live GST session. Runs the cascade
// (exact → fuzzy → AI → review). Schedule AFTER the gst-sync / gst-2a / gst-ims
// jobs so the candidate pool (2B + 2A) is fresh.
//
// GATED: the reactive path (scheduleReconcile) already re-matches on every bill /
// 2A / 2B change, so this daily pass is a BACKSTOP — it skips (zero AI calls) when a
// recent reactive run already covered every input. It does real work only when the
// reactive path went silent or a fresh input landed since. See reconcileForUser.
//
// Schedule on Heroku Scheduler, once daily (e.g. 04:00 UTC):
//   pnpm gst-reconcile
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const supabase = createServerClient()
  const t0 = Date.now()
  const { data: creds } = await supabase.from("gst_credentials").select("user_id").eq("status", "active")

  const report = { users: 0, ok: 0, skipped: 0, failed: 0, atRisk: 0, aiCalls: 0 }
  const results: Array<Record<string, unknown>> = []

  for (const c of creds ?? []) {
    const userId = c.user_id as string
    report.users++
    try {
      const r = await reconcileForUser(userId, { gated: true })
      if (r.skipped) {
        report.skipped++
        results.push({ userId, skipped: true })
        continue
      }
      report.ok++
      report.atRisk += r.byState["missing_in_2b"] ?? 0
      report.aiCalls += r.aiCalls
      results.push({ userId, bills: r.bills, findings: r.findings, aiCalls: r.aiCalls, byState: r.byState })
    } catch (e) {
      report.failed++
      const msg = e instanceof Error ? e.message : String(e)
      console.error(`[cron/gst-reconcile] user=${userId} failed:`, msg)
      results.push({ userId, error: msg })
    }
  }

  await supabase.from("cron_heartbeat").upsert(
    { job_name: "gst-reconcile", last_run_at: new Date().toISOString(), rows_affected: report.atRisk },
    { onConflict: "job_name" },
  )

  console.log(`[cron/gst-reconcile] users=${report.users} ok=${report.ok} skipped=${report.skipped} failed=${report.failed} atRisk=${report.atRisk} aiCalls=${report.aiCalls} in ${Date.now() - t0}ms`)
  return NextResponse.json({ ok: true, report, results })
}
