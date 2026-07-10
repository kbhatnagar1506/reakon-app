export const runtime = "nodejs"

// Self-service account deletion (DPDP erasure). The signed-in user erases THEIR OWN
// account and all data. Confirmed by re-typing their registered phone number.
//
// This does the immediate lockout + schedules physical erasure:
//   1. soft-delete the user (users.deleted_at) — the erasure marker the purge cron reads
//   2. mark every document deleted_at → the purge cron wipes Storage objects + rows
//   3. disconnect GST: status='revoked' + wipe encrypted tokens → all crons skip them,
//      no further processing, tokens gone
//   4. revoke every session + trusted device → the user is logged out everywhere now
//   5. clear the session cookie
// The purge-data cron then hard_delete_user()s the row, whose FK cascade removes every
// user-scoped table (verified: all 20+ user_id FKs are ON DELETE CASCADE). userId comes
// from the session ONLY — a caller can never delete someone else's account.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { rateLimit } from "@/lib/ratelimit"

function normPhone(s: string | null | undefined): string {
  const d = (s ?? "").replace(/\D/g, "")
  return d.length > 10 ? d.slice(-10) : d
}

export async function POST(req: NextRequest) {
  const token = req.cookies.get("reakon_session")?.value
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const session = await getSession(token)
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user_id as string

  // Sane backstop against a client-side retry bug triggering repeated delete
  // attempts — this should almost never legitimately be called more than once.
  if (!rateLimit(`account-delete:${userId}`, 3, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
  }

  const supabase = createServerClient()
  const { data: user } = await supabase.from("users").select("phone, deleted_at").eq("id", userId).maybeSingle()
  if (!user) return NextResponse.json({ error: "Account not found." }, { status: 404 })

  // Confirmation: re-type the registered phone number.
  const { confirmPhone } = await req.json().catch(() => ({ confirmPhone: "" }))
  if (!user.phone || normPhone(confirmPhone) !== normPhone(user.phone as string)) {
    return NextResponse.json({ error: "Enter your registered WhatsApp number to confirm." }, { status: 400 })
  }

  const now = new Date().toISOString()
  const phone = user.phone as string
  try {
    // 1. STOP PROCESSING FIRST — disconnect GST (wipe tokens) + revoke every session
    //    and trusted device, so a failure later can't leave the account still live /
    //    still being processed by the crons.
    await supabase.from("gst_credentials")
      .update({ status: "revoked", txn_enc: null, sek_enc: null, token_expires_at: null, pending_otp: false, otp_txn: null })
      .eq("user_id", userId)
    await supabase.from("sessions").update({ revoked_at: now }).eq("user_id", userId).is("revoked_at", null)
    await supabase.from("trusted_devices").delete().eq("user_id", userId)
    // 2. Mark the account DELETED. status='deleted' + phone_verified=false make EVERY
    //    entry gate reject it (WhatsApp inbound checks status==='active'; both login
    //    paths check deleted_at) — so it can't be revived or keep accreting data.
    //    deleted_at is what the purge cron reads to hard-delete.
    await supabase.from("users").update({ deleted_at: now, status: "deleted", phone_verified: false }).eq("id", userId)
    // 3. Mark all documents for erasure → purge cron wipes Storage + rows.
    await supabase.from("documents").update({ deleted_at: now }).eq("user_id", userId).is("deleted_at", null)
    // 4. Erase the phone-keyed auth logs (outside the users FK cascade).
    await supabase.from("otp_send_log").delete().eq("phone", phone)
    await supabase.from("otp_challenges").delete().eq("phone", phone)
  } catch (e) {
    console.error("[account/delete] failed:", e instanceof Error ? e.message : e)
    return NextResponse.json({ error: "Couldn't delete the account. Please try again." }, { status: 500 })
  }

  console.log(`[account/delete] user=${userId} soft-deleted + scheduled for erasure`)
  const res = NextResponse.json({ ok: true })
  res.cookies.set("reakon_session", "", { maxAge: 0, path: "/" })
  return res
}
