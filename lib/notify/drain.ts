// The notification drain — runs every 10 minutes (Heroku Scheduler → cron route).
//
// Events queue at ANY hour (producers are fire-and-forget). This drain:
//   1. Only SENDS inside the IST windows (13:00–14:30, 18:00–18:30, 19:00–20:45).
//   2. Bundles ALL of a user's due events into ONE natural brief (composeBrief,
//      the agent's voice) — never one message per event.
//   3. Daily cap: 1 proactive bundle/user/day; a 2nd only when something URGENT
//      is pending; never a 3rd. Derived from sent rows (distinct batch_id since
//      IST day start) — no counter to drift. Audit-only events carry no batch_id
//      and never count.
//   4. Atomic claim: pending → bundled with a fresh batch_id in one UPDATE, so an
//      overlapping drain (Heroku one-off dynos CAN overlap) can never double-send.
//   5. Delivery: inside the user's 24h session → free-form; outside → the
//      reakon_owner_brief template. Template unconfigured → events go BACK to
//      pending with a 30-min not_before (deferred, never failed).
//   6. Failure → attempts++, back to pending; 5 strikes → failed (visible in ops).
//
// NOTIFY_DRY_RUN=1: full pipeline minus the Twilio call (logs the would-be brief,
// marks sent) — for ops/testing without messaging a real user.

import { createServerClient } from "@/lib/supabase/server"
import { sendMessage, sendOwnerBriefTemplate, ownerBriefTemplateReady } from "@/lib/whatsapp"
import { isInSessionWindow, inIstSendWindow } from "@/lib/notify/session"
import { composeBrief, type BriefEvent } from "@/lib/notify/compose"
import { startOfIstDayIso } from "@/lib/ist"

const STALE_AFTER_MS = 48 * 60 * 60 * 1000 // an unsent 2-day-old event is noise, not news
const MAX_ATTEMPTS = 5
const DAILY_CAP = 2                        // absolute; the 2nd needs an urgent event

export interface DrainReport {
  ranAt: string
  inWindow: boolean
  usersConsidered: number
  sent: number
  deferredCap: number
  deferredTemplate: number
  suppressedStale: number
  failed: number
  dryRun: boolean
}

export async function drainNotifications(now: Date = new Date()): Promise<DrainReport> {
  const supabase = createServerClient()
  const dryRun = process.env.NOTIFY_DRY_RUN === "1"
  const report: DrainReport = {
    ranAt: now.toISOString(), inWindow: inIstSendWindow(now), usersConsidered: 0,
    sent: 0, deferredCap: 0, deferredTemplate: 0, suppressedStale: 0, failed: 0, dryRun,
  }

  // Outside the send windows events just keep queuing — nothing to do.
  if (!report.inWindow) return report

  // Suppress stale events globally first (cheap, keeps briefs fresh).
  const staleBefore = new Date(now.getTime() - STALE_AFTER_MS).toISOString()
  const { data: stale } = await supabase
    .from("notification_events")
    .update({ status: "suppressed" })
    .eq("status", "pending")
    .lt("created_at", staleBefore)
    .select("id")
  report.suppressedStale = stale?.length ?? 0

  // Users with due pending events.
  const { data: due } = await supabase
    .from("notification_events")
    .select("user_id, priority")
    .eq("status", "pending")
    .lte("not_before", now.toISOString())
  if (!due?.length) return report

  const byUser = new Map<string, { urgent: boolean }>()
  for (const r of due) {
    const e = byUser.get(r.user_id as string) ?? { urgent: false }
    if (r.priority === "urgent") e.urgent = true
    byUser.set(r.user_id as string, e)
  }
  report.usersConsidered = byUser.size

  const dayStartIso = startOfIstDayIso(now)

  for (const [userId, { urgent }] of byUser) {
    try {
      // Daily cap — distinct batches sent since IST midnight.
      const { data: sentToday } = await supabase
        .from("notification_events")
        .select("batch_id")
        .eq("user_id", userId)
        .eq("status", "sent")
        .not("batch_id", "is", null)
        .gte("sent_at", dayStartIso)
      const batchesToday = new Set((sentToday ?? []).map((r) => r.batch_id as string)).size
      if (batchesToday >= DAILY_CAP || (batchesToday >= 1 && !urgent)) {
        report.deferredCap++
        continue
      }

      const { data: user } = await supabase.from("users").select("phone, name").eq("id", userId).maybeSingle()
      if (!user?.phone) { report.deferredCap++; continue }

      // Out-of-window sends need the approved template — if it isn't configured
      // yet, DEFER (don't claim, don't fail) and retry in 30 minutes.
      const inSession = await isInSessionWindow(userId)
      if (!inSession && !ownerBriefTemplateReady() && !dryRun) {
        await supabase
          .from("notification_events")
          .update({ not_before: new Date(now.getTime() + 30 * 60 * 1000).toISOString() })
          .eq("user_id", userId).eq("status", "pending")
        report.deferredTemplate++
        continue
      }

      // ATOMIC CLAIM — pending → bundled under a fresh batch_id. An overlapping
      // drain's identical UPDATE matches zero rows and sends nothing.
      const batchId = crypto.randomUUID()
      const { data: claimed } = await supabase
        .from("notification_events")
        .update({ status: "bundled", batch_id: batchId })
        .eq("user_id", userId)
        .eq("status", "pending")
        .lte("not_before", now.toISOString())
        .select("id, kind, priority, payload")
      if (!claimed?.length) continue

      const events: BriefEvent[] = claimed.map((c) => ({
        kind: c.kind as string,
        priority: c.priority as string,
        payload: (c.payload ?? {}) as Record<string, unknown>,
      }))

      try {
        const brief = await composeBrief(events, user.name as string | null)
        if (dryRun) {
          console.log(`[notify/drain] DRY RUN user=${userId} batch=${batchId} events=${events.length} brief:\n${brief}`)
        } else if (inSession) {
          await sendMessage({ phone: user.phone as string, body: brief, userId })
        } else {
          await sendOwnerBriefTemplate({ phone: user.phone as string, brief, userId })
        }
        await supabase
          .from("notification_events")
          .update({ status: "sent", sent_at: new Date().toISOString() })
          .eq("batch_id", batchId)
        report.sent++
        console.log(`[notify/drain] sent user=${userId} batch=${batchId} events=${events.length} mode=${dryRun ? "dry" : inSession ? "freeform" : "template"}`)
      } catch (sendErr) {
        // Unclaim: bump attempts, park hard-failures, return the rest to pending.
        console.error(`[notify/drain] send failed user=${userId}:`, sendErr instanceof Error ? sendErr.message : sendErr)
        const ids = claimed.map((c) => c.id as string)
        const { data: rows } = await supabase
          .from("notification_events").select("id, attempts").in("id", ids)
        for (const r of rows ?? []) {
          const attempts = Number(r.attempts ?? 0) + 1
          await supabase
            .from("notification_events")
            .update({ status: attempts >= MAX_ATTEMPTS ? "failed" : "pending", attempts, batch_id: null })
            .eq("id", r.id)
        }
        report.failed++
      }
    } catch (e) {
      console.error(`[notify/drain] user=${userId} crashed:`, e instanceof Error ? e.message : e)
      report.failed++
    }
  }

  return report
}
