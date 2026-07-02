export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { syncImsForUser, pushPendingImsActions } from "@/lib/gst/ims"
import { GstError } from "@/lib/gst/errors"
import { maybeSendImsDigest } from "@/lib/gst/ims-whatsapp"

// Twice-daily IMS reconcile: for every live GST session,
//   1. SYNC  — pull the IMS inbox (all 8 sections) so new supplier invoices appear
//              and portal_status reflects the latest portal state.
//   2. PUSH  — commit any queued Accept/Reject/Pending the user saved in the
//              dashboard to the portal via /ims/save, then poll + flip push_state.
//
// Sync first so already-landed choices get auto-reconciled (pushPending skips rows
// the portal already reflects). Idempotent + safe to run repeatedly.
//
// Schedule on Heroku Scheduler as ONE daily job (~9 GSP calls/user): IMS only has a
// monthly deadline (2B drafts on the 14th), so a 24h-fresh inbox is plenty. Users
// racing the cutoff push on demand via the dashboard "Push to portal now" button
// (/api/gst/ims/push). Run e.g. 03:00 UTC:
//   pnpm gst-ims
// which POSTs here with the CRON_SECRET.

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const supabase = createServerClient()
  const t0 = Date.now()

  const { data: creds } = await supabase
    .from("gst_credentials")
    .select("user_id")
    .eq("status", "active")

  const report = { users: 0, synced: 0, syncFailed: 0, pushedUsers: 0, pushedDocs: 0, pushFailedDocs: 0 }
  const results: Array<Record<string, unknown>> = []

  for (const c of creds ?? []) {
    const userId = c.user_id as string
    report.users++
    const row: Record<string, unknown> = { userId }

    // 1. Sync inbox.
    try {
      const s = await syncImsForUser(userId)
      report.synced++
      row.synced = s.persisted
    } catch (e) {
      report.syncFailed++
      const msg = e instanceof GstError ? `${e.kind}: ${e.message}` : e instanceof Error ? e.message : String(e)
      console.error(`[cron/gst-ims] user=${userId} sync failed:`, msg)
      row.syncError = msg
      // A sync failure (e.g. lapsed session) usually means the push will fail too;
      // still attempt it — pushPending no-ops cleanly when there's nothing queued.
    }

    // 2. Push queued choices FIRST — the digest that follows must not announce
    //    invoices as "needing a decision" seconds before this same run pushes
    //    the user's already-made choice on them.
    try {
      const p = await pushPendingImsActions(userId)
      if (p.pushed > 0) report.pushedUsers++
      report.pushedDocs += p.pushed
      report.pushFailedDocs += p.failed
      row.push = p
    } catch (e) {
      const msg = e instanceof GstError ? `${e.kind}: ${e.message}` : e instanceof Error ? e.message : String(e)
      console.error(`[cron/gst-ims] user=${userId} push failed:`, msg)
      row.pushError = msg
    }

    // 3. WhatsApp digest — notify user about still-pending IMS decisions (if in session window).
    try {
      const digestResult = await maybeSendImsDigest(userId)
      row.imsDigest = digestResult
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error(`[cron/gst-ims] user=${userId} digest failed:`, msg)
      row.digestError = msg
    }

    results.push(row)
  }

  await supabase.from("cron_heartbeat").upsert(
    { job_name: "gst-ims", last_run_at: new Date().toISOString(), rows_affected: report.pushedDocs },
    { onConflict: "job_name" },
  )

  console.log(
    `[cron/gst-ims] users=${report.users} synced=${report.synced} syncFailed=${report.syncFailed} ` +
    `pushedDocs=${report.pushedDocs} pushFailedDocs=${report.pushFailedDocs} in ${Date.now() - t0}ms`,
  )
  return NextResponse.json({ ok: true, report, results })
}
