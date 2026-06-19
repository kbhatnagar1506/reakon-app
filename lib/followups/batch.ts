// Bulk handling: turn a stack of forwarded bills into ONE summary instead of a
// notification per document. Extraction still runs per-doc (the dashboard stays
// live) — only the WhatsApp messaging is debounced.
//
// Mechanism: every arriving doc bumps a per-user ingest window (atomic SQL fn).
// The first few docs get individual verdicts; past the burst threshold we send
// one "batch incoming" notice and hold the rest, then flush ONE summary once the
// user goes quiet. Flush fires two ways: an in-process debounce timer (fast,
// primary) and a cron sweep (backstop for dyno restarts / multi-dyno).

import { createServerClient } from "@/lib/supabase/server"
import { sendMessage } from "@/lib/whatsapp"
import { buildBatchSummary, type BatchRow } from "@/lib/itc/messages"

/** Docs 1..BURST get individual verdicts; doc BURST+1 trips batch mode. */
export const BURST_THRESHOLD = 3

/** How long the user must be quiet before we flush the summary. */
const FLUSH_IDLE_MS = 45_000

/** Atomic "a document arrived" — returns the running count + whether it opened a new window. */
export async function bumpIngestWindow(userId: string): Promise<{ docCount: number; isNew: boolean }> {
  const supabase = createServerClient()
  const { data, error } = await supabase.rpc("bump_ingest_window", {
    p_user_id: userId,
    p_window_secs: 60,
  })
  if (error || !Array.isArray(data) || !data.length) {
    // Fail OPEN as a fresh single doc so the user still gets their verdict.
    if (error) console.error("[batch] bump_ingest_window failed:", error.message)
    return { docCount: 1, isNew: true }
  }
  const row = data[0] as { doc_count: number; is_new: boolean }
  return { docCount: row.doc_count, isNew: row.is_new }
}

// In-process debounce timers (one per user). A long-running dyno keeps these
// alive across requests; flushBatch is idempotent so multi-dyno can't double-send.
const flushTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** (Re)arm the debounce — flush ~45s after the last held doc. */
export function armBatchFlush(userId: string, phone: string): void {
  const existing = flushTimers.get(userId)
  if (existing) clearTimeout(existing)
  const t = setTimeout(() => {
    flushTimers.delete(userId)
    flushBatch(userId, phone).catch((e) => console.error("[batch] flush failed:", e))
  }, FLUSH_IDLE_MS)
  if (typeof (t as { unref?: () => void }).unref === "function") (t as { unref: () => void }).unref()
  flushTimers.set(userId, t)
}

/**
 * Flush one user's batch. Idempotent: atomically claims the window (only one
 * caller wins) and only summarises if it genuinely crossed the burst threshold
 * and the user has gone quiet.
 */
export async function flushBatch(userId: string, phone?: string): Promise<void> {
  const supabase = createServerClient()
  const idleCutoff = new Date(Date.now() - FLUSH_IDLE_MS).toISOString()

  const { data: claimed } = await supabase
    .from("whatsapp_ingest_windows")
    .update({ flushed: true })
    .eq("user_id", userId)
    .eq("flushed", false)
    .lte("last_doc_at", idleCutoff)
    .select("doc_count, window_started_at")
    .maybeSingle()

  if (!claimed) return // someone else flushed, or not idle yet
  if ((claimed.doc_count as number) <= BURST_THRESHOLD) return // individual verdicts already covered it

  let toPhone = phone
  if (!toPhone) {
    const { data: u } = await supabase.from("users").select("phone").eq("id", userId).maybeSingle()
    toPhone = (u?.phone as string) ?? undefined
  }
  if (!toPhone) return

  // Everything this user processed since the window opened is this batch.
  const { data: rows } = await supabase
    .from("document_extractions")
    .select("itc_scenario, itc_blocked, itc_amount, vendor_name, status, needs_review, flagged_for_review")
    .eq("user_id", userId)
    .gte("created_at", claimed.window_started_at as string)

  const summary = buildBatchSummary((rows ?? []) as BatchRow[])
  if (summary) await sendMessage({ phone: toPhone, body: summary, userId })
}

/** Cron backstop: flush every window that's gone idle and isn't flushed yet. */
export async function flushStaleWindows(): Promise<number> {
  const supabase = createServerClient()
  const idleCutoff = new Date(Date.now() - FLUSH_IDLE_MS).toISOString()
  const { data } = await supabase
    .from("whatsapp_ingest_windows")
    .select("user_id")
    .eq("flushed", false)
    .lte("last_doc_at", idleCutoff)
    .limit(200)

  let n = 0
  for (const w of data ?? []) {
    await flushBatch(w.user_id as string)
    n++
  }
  return n
}
