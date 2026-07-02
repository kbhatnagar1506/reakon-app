// Follow-up engine — picks ONE value hook (or a scenario-critical offer) to send
// after a verdict. The product rule: a follow-up offers to do MORE (insight /
// action), it never asks permission for the obvious. CA hand-offs were removed
// on purpose — Reakon is confident, not timid.
//
// Precedence:
//   1. Scenario-critical offers (always, not cadenced):
//        - duplicate  → confirm whether it's a corrected version (the question is
//          already in Message-2, so no extra message — just arm the action)
//        - claimable + not-yet-connected → the connect offer
//   2. Value hooks (only when there's something worth offering AND we're not
//      pestering — gated on per-user cadence + "don't repeat the last hook"):
//        - recurring vendor → their running total
//        - blocked          → month's blocked tally for the CA
//        - claimable        → month's claimable snapshot

import type { ExtractionResult } from "@/lib/gemini"
import type { ItcVerdict } from "@/lib/itc/engine"
import { createServerClient } from "@/lib/supabase/server"
import { inr } from "@/lib/itc/format"
import {
  monthlyClaimableItc,
  monthlyBlockedTally,
  vendorBillCount,
  vendorRunningTotal,
} from "@/lib/itc/stats"

export type PendingActionType =
  | "confirm_duplicate"
  | "connect_gst"
  | "itc_snapshot"
  | "blocked_tally"
  | "vendor_total"
  | "ims_review"
  | "agent_confirm"

export interface FollowUp {
  action: PendingActionType
  /** Extra message to send. Omitted when the prompt already lives in Message-2 (duplicate). */
  message3?: string
  payload?: Record<string, unknown>
  /** Value hooks update the cadence markers + are rate-limited; critical offers aren't. */
  isValueHook: boolean
}

// Don't fire a value hook more than once every few hours per user.
const VALUE_HOOK_MIN_GAP_MS = 4 * 60 * 60 * 1000

export async function pickFollowUp(opts: {
  result: ExtractionResult
  verdict: ItcVerdict
  userId: string
  gstConnected: boolean
  duplicateOfDocId?: string | null
}): Promise<FollowUp | null> {
  const { result, verdict, userId, gstConnected, duplicateOfDocId } = opts

  // 1. Scenario-critical offers — always, never cadenced.
  if (verdict.scenario === "duplicate") {
    return {
      action: "confirm_duplicate",
      payload: duplicateOfDocId ? { supersedes: duplicateOfDocId } : undefined,
      isValueHook: false,
    }
  }
  if (verdict.scenario === "claimable_pending_connector" && !gstConnected) {
    return {
      action: "connect_gst",
      message3: "Connect your GST account and I'll confirm these the moment your vendor files. Want to set it up?",
      isValueHook: false,
    }
  }

  // 2. Value hooks — rate-limited + never repeat the last hook type.
  const supabase = createServerClient()
  const { data: u } = await supabase
    .from("users")
    .select("last_followup_at, last_followup_type")
    .eq("id", userId)
    .maybeSingle()

  const lastAt = u?.last_followup_at ? new Date(u.last_followup_at).getTime() : 0
  if (Date.now() - lastAt < VALUE_HOOK_MIN_GAP_MS) return null
  const lastType = u?.last_followup_type ?? null

  // Recurring vendor — works for any scenario where we have claimable history.
  if (result.vendor_name && lastType !== "vendor_total") {
    const bills = await vendorBillCount(userId, result.vendor_name)
    if (bills >= 3) {
      const t = await vendorRunningTotal(userId, result.vendor_name)
      if (t.count >= 2) {
        return {
          action: "vendor_total",
          message3: `This is bill ${bills} from ${result.vendor_name}. Want their running total — ${inr(t.total)} claimable so far?`,
          payload: { vendor: result.vendor_name },
          isValueHook: true,
        }
      }
    }
  }

  if (verdict.scenario === "blocked" && lastType !== "blocked_tally") {
    const b = await monthlyBlockedTally(userId)
    if (b.count >= 2) {
      return {
        action: "blocked_tally",
        message3: `That's ${inr(b.total)} in blocked credit across ${b.count} bills this month. Want the list for your CA?`,
        isValueHook: true,
      }
    }
  }

  if (verdict.scenario === "claimable_pending_connector" && lastType !== "itc_snapshot") {
    const c = await monthlyClaimableItc(userId)
    if (c.count >= 3) {
      return {
        action: "itc_snapshot",
        message3: `That's ${inr(c.total)} claimable across ${c.count} bills this month. Want the full snapshot?`,
        isValueHook: true,
      }
    }
  }

  return null
}

/** Record that a value hook was sent, for cadence + variety control. */
export async function markFollowupSent(userId: string, type: PendingActionType): Promise<void> {
  const supabase = createServerClient()
  await supabase
    .from("users")
    .update({ last_followup_at: new Date().toISOString(), last_followup_type: type })
    .eq("id", userId)
}
