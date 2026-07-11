export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { checkInvariants } from "@/lib/gst/invariants"
import { enqueue } from "@/lib/notify/events"

// DAILY numbers self-check: run the cross-view invariants (lib/gst/invariants)
// for every GST-connected user. Any drift → an internal_drift outbox event
// (NEVER sent to the user — the drain has no narration for it; it exists so
// "did the numbers drift?" is answerable from the log/DB) + a loud log line.
//
// Schedule on Heroku Scheduler as ONE daily job (after gst-sync/reconcile):
//   pnpm self-check
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const t0 = Date.now()
  const supabase = createServerClient()
  const { data: creds } = await supabase
    .from("gst_credentials")
    .select("user_id")
    .eq("status", "active")

  const report = { users: 0, clean: 0, drifted: 0, failures: [] as Array<Record<string, unknown>> }

  for (const c of creds ?? []) {
    const userId = c.user_id as string
    report.users++
    try {
      const failures = await checkInvariants(userId)
      if (!failures.length) { report.clean++; continue }
      report.drifted++
      for (const f of failures) {
        console.error(`[cron/self-check] DRIFT user=${userId} ${f.invariant}: expected ${f.expected} actual ${f.actual} (Δ ${f.delta})`)
        report.failures.push({ userId, ...f })
      }
      // Audit-only event (pre-marked sent, batch-less) — surfaces in the outbox
      // table for ops queries; the composer never narrates internal_drift.
      void enqueue(userId, "internal_drift", {
        failures: failures.map((f) => ({ invariant: f.invariant, delta: f.delta })),
      }, {
        dedupeKey: `internal_drift:${userId}:${new Date().toISOString().slice(0, 10)}`,
        preSent: true,
      })
    } catch (e) {
      console.error(`[cron/self-check] user=${userId} crashed:`, e instanceof Error ? e.message : e)
    }
  }

  await supabase.from("cron_heartbeat").upsert(
    { job_name: "self-check", last_run_at: new Date().toISOString(), rows_affected: report.drifted },
    { onConflict: "job_name" },
  )
  console.log(`[cron/self-check] users=${report.users} clean=${report.clean} drifted=${report.drifted} in ${Date.now() - t0}ms`)
  return NextResponse.json({ ok: true, report })
}
