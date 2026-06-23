export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { sync2bForUser } from "@/lib/gst/sync2b"
import { GstError } from "@/lib/gst/errors"

// Scheduled GST data refresh (2B + 3B + GSTR-1) — the STATIC, monthly returns.
//
// COST MODEL — each period costs 3 GSP calls (fetch2B + fetch3B + fetch1Summary):
//   • initial backfill (new connection, no snapshots) → 12 months × 3 = 36 calls, ONCE.
//   • routine refresh (already backfilled) → GST_SYNC_MONTHS × 3 calls/run.
//
// 2B/3B/GSTR-1 are STATIC once filed (2B generates ~14th; 3B/GSTR-1 filed ~11th–20th),
// so this only needs to run MONTHLY — once the latest period is generated/filed. The
// live, during-the-month inward view is GSTR-2A, refreshed DAILY by the separate
// gst-2a cron. (Idempotent regardless — unchanged periods are chksum no-ops — so running
// it more often is safe, just wasteful.)
//
// Schedule on Heroku Scheduler as ONE monthly job (e.g. the 16th, after 2B generates):
//   pnpm gst-sync
// which POSTs here with the CRON_SECRET.

const INCREMENTAL_MONTHS = Number(process.env.GST_SYNC_MONTHS ?? 3) || 3

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const supabase = createServerClient()
  const t0 = Date.now()

  // Every live GST session. The gst-refresh-tokens cron keeps these tokens valid;
  // a user whose session has lapsed simply errors here and is skipped (logged).
  const { data: creds } = await supabase
    .from("gst_credentials")
    .select("user_id")
    .eq("status", "active")

  const report = { users: 0, initial: 0, incremental: 0, failed: 0, gspCalls: 0, periodsReady: 0 }
  const results: Array<Record<string, unknown>> = []

  for (const c of creds ?? []) {
    const userId = c.user_id as string
    report.users++

    // First run for this user (no current snapshots) → full backfill; else trailing window.
    const { count } = await supabase
      .from("gstr2b_snapshots")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("is_current", true)
    const months = (count ?? 0) > 0 ? INCREMENTAL_MONTHS : 12
    if (months === 12) report.initial++
    else report.incremental++

    try {
      const r = await sync2bForUser(userId, { months })
      report.gspCalls += months * 3
      report.periodsReady += r.readyCount
      results.push({ userId, months, ready: r.readyCount, claimed: r.claimedCount, gstr1: r.gstr1Count })
    } catch (e) {
      report.failed++
      const msg = e instanceof GstError ? `${e.kind}: ${e.message}` : e instanceof Error ? e.message : String(e)
      console.error(`[cron/gst-sync] user=${userId} (${months}mo) failed:`, msg)
      results.push({ userId, months, error: msg })
    }
  }

  // Heartbeat, matching the other cron jobs.
  await supabase.from("cron_heartbeat").upsert(
    { job_name: "gst-sync", last_run_at: new Date().toISOString(), rows_affected: report.periodsReady },
    { onConflict: "job_name" },
  )

  console.log(
    `[cron/gst-sync] users=${report.users} initial=${report.initial} incremental=${report.incremental} ` +
    `failed=${report.failed} gspCalls=${report.gspCalls} in ${Date.now() - t0}ms`,
  )
  return NextResponse.json({ ok: true, report, results })
}
