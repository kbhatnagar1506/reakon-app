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

export async function setPendingAction(
  userId: string,
  a: { action_type: PendingActionType; document_id?: string | null; payload?: Record<string, unknown>; ttlMs?: number },
): Promise<void> {
  const supabase = createServerClient()
  const now = Date.now()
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
