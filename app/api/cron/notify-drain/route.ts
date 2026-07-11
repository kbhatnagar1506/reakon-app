export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { drainNotifications } from "@/lib/notify/drain"

// EVERY-10-MINUTES notification drain. Producers enqueue events at any hour; this
// bundles each user's pending events into ONE natural WhatsApp brief and sends it
// inside the allowed IST windows (13:00–14:30, 18:00–18:30, 19:00–20:45), max one
// bundle/user/day (a second only for urgent events). Outside the windows it exits
// in milliseconds — running it 24/7 every 10 min is by design.
//
// Schedule on Heroku Scheduler every 10 minutes:
//   pnpm notify-drain
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const t0 = Date.now()
  const supabase = createServerClient()

  try {
    const report = await drainNotifications()
    await supabase.from("cron_heartbeat").upsert(
      { job_name: "notify-drain", last_run_at: new Date().toISOString(), rows_affected: report.sent },
      { onConflict: "job_name" },
    )
    if (report.inWindow) console.log(`[cron/notify-drain] done in ${Date.now() - t0}ms`, report)
    return NextResponse.json({ ok: true, report })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error(`[cron/notify-drain] FAILED after ${Date.now() - t0}ms:`, msg)
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}
