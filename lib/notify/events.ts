// Notification event producers' single entry point.
//
// enqueue() is deliberately tiny and NEVER throws — producers call it fire-and-
// forget from hot paths (sync loops, reconcile, webhooks) and a notification
// failure must never break the work that produced it. Duplicate events are a
// non-event: dedupe_key is UNIQUE and conflicts are swallowed.

import { createServerClient } from "@/lib/supabase/server"

export type NotifKind =
  | "twob_ready"                  // a period's GSTR-2B just landed → "your May 2B is in: ₹X claimable"
  | "recon_risk_new"              // a bill NEWLY went at-risk vs the previous run
  | "itc_landed"                  // a previously at-risk/review bill matched — credit arrived
  | "vendor_unfiled_predeadline"  // owner brief: vendor GSTR-1 closes in N days, nudge status
  | "deadline_generic"            // owner's own GSTR-1/3B/16(4)/180-day offsets
  | "ims_deadline"                // IMS invoices approaching deemed-acceptance cutoff
  | "vendor_replied"              // audit trail of the reactive owner alert (pre-marked sent)
  | "internal_drift"              // self-check found a numbers invariant broken (never user-sent)

export interface EnqueueOpts {
  dedupeKey: string
  priority?: "normal" | "urgent"
  notBefore?: Date
  /** Pre-mark as sent — audit-only events that were already delivered reactively
   *  (e.g. vendor_replied's immediate owner alert). Never counted vs the daily cap
   *  (cap counts distinct batch_id; these carry none). */
  preSent?: boolean
}

export async function enqueue(
  userId: string,
  kind: NotifKind,
  payload: Record<string, unknown>,
  opts: EnqueueOpts,
): Promise<void> {
  try {
    const supabase = createServerClient()
    const { error } = await supabase.from("notification_events").upsert(
      {
        user_id: userId,
        kind,
        payload,
        dedupe_key: opts.dedupeKey,
        priority: opts.priority ?? "normal",
        not_before: (opts.notBefore ?? new Date()).toISOString(),
        ...(opts.preSent ? { status: "sent", sent_at: new Date().toISOString() } : {}),
      },
      { onConflict: "dedupe_key", ignoreDuplicates: true },
    )
    if (error) console.error(`[notify] enqueue failed kind=${kind} user=${userId}: ${error.message}`)
  } catch (e) {
    console.error(`[notify] enqueue crashed kind=${kind} user=${userId}:`, e instanceof Error ? e.message : e)
  }
}
