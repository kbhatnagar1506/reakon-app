export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { sync2bForUser } from "@/lib/gst/sync2b"
import { GstError } from "@/lib/gst/errors"
import { windowPeriods } from "@/lib/gst/window"
import { IST_OFFSET_MS } from "@/lib/ist"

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

// Statutory availability days (day of the month AFTER a period) — when each return
// is expected to exist. Used by the self-gate to know whether missing data is
// "not filed yet" (don't expect it) vs "genuinely stale" (should re-pull).
const AVAIL_DAY = { gstr1: 11, twob: 14, threeb: 20 } as const

/** Is `day`-of-the-month-after `period` already in the past, in IST? i.e. should
 *  this return be available by `now`. Periods older than the previous month are
 *  always past their availability day. */
function expectedBy(period: string, day: number, now: Date): boolean {
  const m = Number(period.slice(0, 2)), y = Number(period.slice(2))
  const nm = m === 12 ? 0 : m          // 0-based NEXT month
  const ny = m === 12 ? y + 1 : y
  const availStartUtc = Date.UTC(ny, nm, day, 0, 0, 0) - IST_OFFSET_MS // 00:00 IST of the avail day
  return now.getTime() >= availStartUtc
}

/**
 * Cheap, GSP-FREE gate: is everything a routine sync would refresh already present?
 * Reads only the local snapshot tables (3 indexed selects, no portal calls). Returns
 * true — meaning SKIP this user with zero GSP calls — only when, for every period in
 * the sync window, each return that is statutorily EXPECTED to be available by now is
 * present:
 *   • 2B once past the 14th of the next month,  • GSTR-1 past the 11th,  • 3B past the 20th.
 * A genuinely-new period (its 2B just generated), a still-pending filing, or a late
 * filing we haven't pulled all make this false → the full sync runs. So daily
 * scheduling costs ~nothing on the ~29 days/month nothing new is available, and does
 * real work exactly when a new period appears or a return gets filed.
 */
async function isSyncCurrent(
  supabase: ReturnType<typeof createServerClient>,
  userId: string,
  now: Date,
): Promise<boolean> {
  const periods = windowPeriods(now, INCREMENTAL_MONTHS)
  const [b2b, b3b, g1] = await Promise.all([
    // 'no_data' = we already CHECKED this period and it's legitimately empty (no
    // registered purchases) → counts as satisfied, so an empty-2B month doesn't
    // force a daily re-fetch. Reads still filter status='ready', so no display impact.
    supabase.from("gstr2b_snapshots").select("rtnprd").eq("user_id", userId).eq("is_current", true).in("status", ["ready", "no_data"]).in("rtnprd", periods),
    supabase.from("gstr3b_summaries").select("retperiod").eq("user_id", userId).eq("is_current", true).eq("filed", true).in("retperiod", periods),
    supabase.from("gstr1_summaries").select("retperiod").eq("user_id", userId).eq("is_current", true).eq("filed", true).in("retperiod", periods),
  ])
  const have2b = new Set((b2b.data ?? []).map((r) => r.rtnprd as string))
  const have3b = new Set((b3b.data ?? []).map((r) => r.retperiod as string))
  const haveG1 = new Set((g1.data ?? []).map((r) => r.retperiod as string))
  for (const p of periods) {
    if (expectedBy(p, AVAIL_DAY.twob, now) && !have2b.has(p)) return false
    if (expectedBy(p, AVAIL_DAY.gstr1, now) && !haveG1.has(p)) return false
    if (expectedBy(p, AVAIL_DAY.threeb, now) && !have3b.has(p)) return false
  }
  return true
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const supabase = createServerClient()
  const t0 = Date.now()
  const now = new Date()

  // Every live GST session. The gst-refresh-tokens cron keeps these tokens valid;
  // a user whose session has lapsed simply errors here and is skipped (logged).
  const { data: creds } = await supabase
    .from("gst_credentials")
    .select("user_id")
    .eq("status", "active")

  const report = { users: 0, initial: 0, incremental: 0, skipped: 0, failed: 0, gspCalls: 0, periodsReady: 0 }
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

    // SELF-GATE: an already-backfilled user whose window is fully current has nothing
    // new to pull — skip with ZERO GSP calls. This is what makes daily scheduling cheap
    // (only the ~1 day/month a new period appears does real work). Never gates a first
    // backfill (months===12).
    if (months === INCREMENTAL_MONTHS && await isSyncCurrent(supabase, userId, now)) {
      report.skipped++
      results.push({ userId, skipped: true })
      continue
    }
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
    `skipped=${report.skipped} failed=${report.failed} gspCalls=${report.gspCalls} in ${Date.now() - t0}ms`,
  )
  return NextResponse.json({ ok: true, report, results })
}
