export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { escalateNudges } from "@/lib/gst/recovery"
import { runVendorPredeadline } from "@/lib/gst/vendor-predeadline"

// DAILY vendor recovery sweep — two passes:
//   1. escalateNudges: re-nudge vendors reminded 7+ days ago who are still
//      holding up credit, up to 3 total reminders, then give up.
//   2. runVendorPredeadline: at 7/3/1 days before the month's GSTR-1 deadline
//      (the 11th — 2B closes the 14th), nudge EVERY at-risk vendor directly and
//      enqueue the owner's brief event. Non-offset days no-op.
// The 7-day per-vendor rate limit inside nudgeVendor paces all sends across both
// passes, so running this daily is safe and idempotent.
//
// Schedule on Heroku Scheduler as ONE daily job (after gst-reconcile so the
// at-risk view is fresh):
//   pnpm vendor-escalate
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const t0 = Date.now()
  const supabase = createServerClient()

  try {
    const report = await escalateNudges()
    const predeadline = await runVendorPredeadline().catch((e) => {
      console.error("[cron/vendor-escalate] predeadline pass failed:", e instanceof Error ? e.message : e)
      return null
    })
    await supabase.from("cron_heartbeat").upsert(
      { job_name: "vendor-escalate", last_run_at: new Date().toISOString(), rows_affected: report.reNudged + (predeadline?.nudged ?? 0) },
      { onConflict: "job_name" },
    )
    console.log(`[cron/vendor-escalate] done in ${Date.now() - t0}ms`, report, predeadline)
    return NextResponse.json({ ok: true, report, predeadline })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error(`[cron/vendor-escalate] FAILED after ${Date.now() - t0}ms:`, msg)
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}
