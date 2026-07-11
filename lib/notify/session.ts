// Shared messaging-window helpers.
//
// isInSessionWindow — Meta's 24h rule: free-form WhatsApp is only deliverable for
// 24h after the user's last inbound message; outside it, only approved templates.
// This used to be duplicated (byte-identical) in lib/gst/reminders.ts and
// lib/gst/ims-whatsapp.ts — this is now the one copy.
//
// inIstSendWindow — Reakon's own send policy: proactive briefs go out only inside
// the windows the founder picked (when owners actually check their phones):
// 13:00–14:30, 18:00–18:30, 19:00–20:45 IST. Events queue at any hour; only
// SENDING is windowed. India has no DST, so fixed +05:30 math is exact.

import { createServerClient } from "@/lib/supabase/server"
import { IST_OFFSET_MS } from "@/lib/ist"

/** True if the user texted us in the last 23h (their 24h WhatsApp session is open;
 *  23h leaves margin so a send never races the window's edge). */
export async function isInSessionWindow(userId: string): Promise<boolean> {
  const supabase = createServerClient()
  const since = new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString()
  const { count } = await supabase
    .from("whatsapp_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("direction", "inbound")
    .gte("created_at", since)
  return (count ?? 0) > 0
}

// [startMinute, endMinute] pairs, inclusive, minutes since IST midnight.
const SEND_WINDOWS: Array<[number, number]> = [
  [13 * 60, 14 * 60 + 30],       // 13:00–14:30
  [18 * 60, 18 * 60 + 30],       // 18:00–18:30
  [19 * 60, 20 * 60 + 45],       // 19:00–20:45
]

/** Is `now` inside one of the proactive send windows (IST)?
 *  NOTIFY_WINDOWS_OVERRIDE=always opens it for testing/ops. */
export function inIstSendWindow(now: Date = new Date()): boolean {
  if (process.env.NOTIFY_WINDOWS_OVERRIDE === "always") return true
  const ist = new Date(now.getTime() + IST_OFFSET_MS)
  const m = ist.getUTCHours() * 60 + ist.getUTCMinutes()
  return SEND_WINDOWS.some(([start, end]) => m >= start && m <= end)
}
