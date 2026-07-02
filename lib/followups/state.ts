// The single in-flight offer per user. When we send a follow-up that expects a
// reply, we record it here; the next inbound text is checked against it before
// falling through to the Q&A assistant. One row per user (latest offer wins).

import { createServerClient } from "@/lib/supabase/server"
import type { PendingActionType } from "@/lib/itc/followups"

const PENDING_TTL_MS = 30 * 60 * 1000
export const IMS_REVIEW_TTL_MS = 24 * 60 * 60 * 1000
// Agent-armed action confirmations expire fast — a stale "YES" must not fire.
export const AGENT_CONFIRM_TTL_MS = 10 * 60 * 1000

export interface PendingAction {
  action_type: PendingActionType
  document_id: string | null
  payload: Record<string, unknown> | null
}

// The table holds ONE row per user (latest wins), so a casual Message-3 offer
// ("want your snapshot?") could silently clobber a live IMS digest numbering or
// an armed action confirmation — orphaning the user's "A 1,3" or "YES" mid-flow.
// Priority: higher-priority rows are never overwritten by lower-priority ones
// while unexpired; equal-or-higher priority always wins (deliberate flows).
const PENDING_PRIORITY: Partial<Record<PendingActionType, number>> = {
  agent_confirm: 2,  // one-shot, armed action — must not be clobbered
  ims_review: 1,     // live digest numbering — 24h contract with the user
}

export async function setPendingAction(
  userId: string,
  a: { action_type: PendingActionType; document_id?: string | null; payload?: Record<string, unknown>; ttlMs?: number },
): Promise<void> {
  const supabase = createServerClient()
  const now = Date.now()

  const newPrio = PENDING_PRIORITY[a.action_type] ?? 0
  const { data: existing } = await supabase
    .from("whatsapp_pending_actions")
    .select("action_type, expires_at")
    .eq("user_id", userId)
    .maybeSingle()
  if (existing && new Date(existing.expires_at as string).getTime() > now) {
    const curPrio = PENDING_PRIORITY[existing.action_type as PendingActionType] ?? 0
    if (curPrio > newPrio) {
      console.log(`[pending] skip: ${a.action_type} won't clobber live ${existing.action_type} (user=${userId})`)
      return
    }
  }

  const ttl = a.ttlMs ?? PENDING_TTL_MS
  await supabase.from("whatsapp_pending_actions").upsert(
    {
      user_id: userId,
      action_type: a.action_type,
      document_id: a.document_id ?? null,
      payload: a.payload ?? null,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + ttl).toISOString(),
    },
    { onConflict: "user_id" },
  )
}

export async function getPendingAction(userId: string): Promise<PendingAction | null> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("whatsapp_pending_actions")
    .select("action_type, document_id, payload, expires_at")
    .eq("user_id", userId)
    .maybeSingle()
  if (!data) return null
  if (new Date(data.expires_at as string).getTime() <= Date.now()) {
    await clearPendingAction(userId)
    return null
  }
  return {
    action_type: data.action_type as PendingActionType,
    document_id: (data.document_id as string) ?? null,
    payload: (data.payload as Record<string, unknown>) ?? null,
  }
}

export async function clearPendingAction(userId: string): Promise<void> {
  const supabase = createServerClient()
  await supabase.from("whatsapp_pending_actions").delete().eq("user_id", userId)
}
