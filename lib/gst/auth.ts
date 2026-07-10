// GST taxpayer session lifecycle (Phase 2: consent / "OAuth").
//
// The flow WhiteBooks exposes is GSTN's OTP chain, not OAuth:
//   1. start:    validate GSTIN (public/search) -> otprequest -> GSTN sends OTP to
//                the TAXPAYER's registered mobile/email -> we stash pending_otp + otp_txn
//   2. complete: user gives us the OTP -> authtoken -> the txn becomes a live ~6h session
//   3. refresh:  re-stamp the txn before 6h (cron) to keep the session alive
//   4. disconnect: logout + mark revoked
//
// The txn IS the session credential (stored encrypted). Everything reads/writes
// gst_credentials via the service-role client.

import { createServerClient } from "@/lib/supabase/server"
import { getProvider } from "@/lib/gst"
import { deriveStateCd } from "@/lib/gst/whitebooks"
import { GstError } from "@/lib/gst/errors"
import { encryptSecret, decryptSecret } from "@/lib/gst/crypto"
import type { TaxpayerContext } from "@/lib/gst/types"

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/
const OTP_TTL_MS = 10 * 60 * 1000

export type ConnStatus = "none" | "pending_otp" | "active" | "expired" | "revoked"

export interface ConnectionView {
  status: ConnStatus
  gstin: string | null
  legalName: string | null
  /** True when status is active AND the token hasn't lapsed. */
  live: boolean
  tokenExpiresAt: string | null
  sessionStartedAt: string | null
}

interface CredRow {
  id: string
  user_id: string
  gstin: string
  state_cd: string
  gst_username_enc: string | null
  txn_enc: string | null
  status: ConnStatus
  token_expires_at: string | null
  session_started_at: string | null
  pending_otp: boolean
  otp_txn: string | null
  otp_requested_at: string | null
  auth_ip: string | null
}

const CRED_COLS =
  "id, user_id, gstin, state_cd, gst_username_enc, txn_enc, status, token_expires_at, session_started_at, pending_otp, otp_txn, otp_requested_at, auth_ip"

async function fetchCred(userId: string): Promise<CredRow | null> {
  const supabase = createServerClient()
  const { data } = await supabase.from("gst_credentials").select(CRED_COLS).eq("user_id", userId).maybeSingle()
  return (data as CredRow | null) ?? null
}

/** Status for the dashboard. Derives "expired" when the token has lapsed. */
export async function getConnectionView(userId: string): Promise<ConnectionView> {
  const supabase = createServerClient()
  // These two reads are independent — run them in one round trip instead of two.
  // The legal_name read is wasted only when there's no credential (onboarding), which
  // is the cold path; the connected hot path saves a full Supabase round trip.
  const [{ data: cred }, { data: user }] = await Promise.all([
    supabase
      .from("gst_credentials")
      .select("gstin, status, token_expires_at, session_started_at")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("users").select("legal_name").eq("id", userId).maybeSingle(),
  ])

  if (!cred) {
    return { status: "none", gstin: null, legalName: null, live: false, tokenExpiresAt: null, sessionStartedAt: null }
  }

  const expired = cred.token_expires_at != null && new Date(cred.token_expires_at).getTime() <= Date.now()
  const status: ConnStatus = cred.status === "active" && expired ? "expired" : (cred.status as ConnStatus)

  return {
    status,
    gstin: cred.gstin ?? null,
    legalName: user?.legal_name ?? null,
    live: status === "active",
    tokenExpiresAt: cred.token_expires_at ?? null,
    sessionStartedAt: cred.session_started_at ?? null,
  }
}

/**
 * Step 1 — validate the GSTIN, trigger the GSTN OTP, stash pending state.
 * Returns whether an OTP was dispatched (it goes to the taxpayer's registered contact).
 */
export async function startConnection(opts: { userId: string; gstin: string; gstUsername: string; clientIp?: string }): Promise<{ legalName: string | null }> {
  const gstin = opts.gstin.trim().toUpperCase()
  const gstUsername = opts.gstUsername.trim()
  if (!GSTIN_RE.test(gstin)) throw new GstError("bad_request", "Enter a valid 15-character GSTIN.")
  if (!gstUsername) throw new GstError("bad_request", "Enter your GST portal username.")

  const provider = getProvider()

  // Validate the GSTIN is real + active before burning an OTP.
  const search = await provider.searchGstin(gstin)
  if (search.status === "Cancelled" || search.status === "Inactive") {
    throw new GstError("bad_request", `This GSTIN is ${search.status.toLowerCase()} on the portal and can't be connected.`)
  }

  const stateCd = deriveStateCd(gstin)
  const otp = await provider.requestOtp({ gstin, gstUsername, stateCd, clientIp: opts.clientIp })

  const supabase = createServerClient()
  // Persist legal_name on the user for display; create/refresh the pending credential row.
  await supabase.from("users").update({ gstin, gst_username: gstUsername, legal_name: search.legalName }).eq("id", opts.userId)

  // Link the consent that authorises this connection. Locked decision: connections
  // must be covered by a WhiteBooks-naming (v2.0+) consent. We record the latest
  // granted consent here; the hard "refuse if consent predates the WhiteBooks notice"
  // gate is a pre-multi-user-launch TODO (the operator connecting their own GSTIN
  // has already consented at registration).
  const { data: consent } = await supabase
    .from("consents")
    .select("id")
    .eq("user_id", opts.userId)
    .eq("event", "granted")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  const now = new Date().toISOString()
  const { error } = await supabase.from("gst_credentials").upsert(
    {
      user_id: opts.userId,
      gstin,
      state_cd: stateCd,
      gst_username_enc: encryptSecret(gstUsername),
      status: "pending_otp",
      pending_otp: true,
      otp_txn: otp.txn,
      otp_requested_at: now,
      auth_ip: opts.clientIp ?? null,
      consent_id: consent?.id ?? null,
      // clear any stale live session
      txn_enc: null,
      token_expires_at: null,
    },
    { onConflict: "user_id" },
  )
  if (error) throw new Error(`gst_credentials upsert failed: ${error.message}`)

  return { legalName: search.legalName }
}

/** Step 2 — exchange the OTP for a live session (the validated txn). */
export async function completeConnection(opts: { userId: string; otp: string; clientIp?: string }): Promise<ConnectionView> {
  const otp = opts.otp.trim()
  if (!/^\d{4,8}$/.test(otp)) throw new GstError("bad_request", "Enter the numeric OTP from your GST-registered mobile/email.")

  const cred = await fetchCred(opts.userId)
  if (!cred || !cred.pending_otp || !cred.otp_txn) {
    throw new GstError("bad_request", "No pending GST connection. Start the connection again.")
  }
  if (cred.otp_requested_at && Date.now() - new Date(cred.otp_requested_at).getTime() > OTP_TTL_MS) {
    throw new GstError("bad_request", "That OTP request expired. Start the connection again.")
  }

  const gstUsername = cred.gst_username_enc ? decryptSecret(cred.gst_username_enc) : ""
  const provider = getProvider()
  const session = await provider.exchangeOtp(
    { gstin: cred.gstin, gstUsername, stateCd: cred.state_cd, clientIp: opts.clientIp },
    otp,
    cred.otp_txn,
  )

  // The txn IS the live session credential. A separate authToken, if WhiteBooks ever
  // returns one (session.authToken), is intentionally NOT persisted/sent — the demo
  // shows the txn carries the session. Revisit only if bring-up proves a token is needed.
  const supabase = createServerClient()
  const now = new Date().toISOString()
  await supabase
    .from("gst_credentials")
    .update({
      status: "active",
      txn_enc: encryptSecret(session.txn),
      sek_enc: session.sek ? encryptSecret(session.sek) : null,
      token_expires_at: session.expiresAt.toISOString(),
      session_started_at: cred.session_started_at ?? now,
      last_refresh_at: now,
      pending_otp: false,
      otp_txn: null,
      refresh_failures: 0,
      // Refresh the stored auth IP with the verify-time value when we have one.
      ...(opts.clientIp ? { auth_ip: opts.clientIp } : {}),
    })
    .eq("user_id", opts.userId)

  return getConnectionView(opts.userId)
}

/** Build a live TaxpayerContext for data calls. Returns null if not active/expired. */
export async function loadContext(userId: string): Promise<TaxpayerContext | null> {
  const cred = await fetchCred(userId)
  if (!cred || cred.status !== "active" || !cred.txn_enc) return null
  if (cred.token_expires_at && new Date(cred.token_expires_at).getTime() <= Date.now()) return null
  return {
    gstin: cred.gstin,
    gstUsername: cred.gst_username_enc ? decryptSecret(cred.gst_username_enc) : "",
    stateCd: cred.state_cd,
    txn: decryptSecret(cred.txn_enc),
    // Re-declare the taxpayer's auth-time IP on background calls (refresh/2B);
    // null for sessions that predate auth_ip — wbRequest falls back to the egress IP.
    clientIp: cred.auth_ip ?? undefined,
  }
}

// ── Silent refresh sweep ─────────────────────────────────────────────────────
// The GSTN auth token (the txn) lives only ~6h. While the taxpayer's portal API
// access is enabled (6h–30d, they pick), we can re-stamp it via /refreshtoken
// with NO new OTP — that's what turns a 30-day portal setting into a 30-day
// hands-off session. This sweep refreshes any active session nearing expiry.
//
// Idempotent + multi-dyno-safe: each row is claimed atomically via refresh_lock_at
// (a stale lock is reclaimable) so two dynos can't double-refresh the same session.

const REFRESH_BUFFER_MS = 20 * 60 * 1000 // refresh when <20 min of life remains
const LOCK_STALE_MS = 5 * 60 * 1000      // a claim older than this is abandoned, reclaimable
const MAX_REFRESH_FAILURES = 5           // give up + force re-OTP after this many

export interface RefreshSweepResult {
  considered: number
  refreshed: number
  expired: number
  failed: number
}

/** Refresh every active session within REFRESH_BUFFER_MS of lapsing. Cron entrypoint. */
export async function refreshDueSessions(): Promise<RefreshSweepResult> {
  const supabase = createServerClient()
  const dueBefore = new Date(Date.now() + REFRESH_BUFFER_MS).toISOString()
  const lockStale = new Date(Date.now() - LOCK_STALE_MS).toISOString()

  const { data: candidates } = await supabase
    .from("gst_credentials")
    .select("id, user_id, refresh_failures")
    .eq("status", "active")
    .not("txn_enc", "is", null)
    .lte("token_expires_at", dueBefore)
    .or(`refresh_lock_at.is.null,refresh_lock_at.lt.${lockStale}`)
    .limit(200)

  const rows = candidates ?? []
  let refreshed = 0, expired = 0, failed = 0

  for (const row of rows) {
    // Atomic claim: re-assert the lock condition in the UPDATE so only one dyno wins.
    const claimedAt = new Date().toISOString()
    const { data: claim } = await supabase
      .from("gst_credentials")
      .update({ refresh_lock_at: claimedAt })
      .eq("id", row.id)
      .or(`refresh_lock_at.is.null,refresh_lock_at.lt.${lockStale}`)
      .select("id")
      .maybeSingle()
    if (!claim) continue // another dyno claimed it first

    try {
      await refreshOneSession(row.user_id)
      refreshed++
    } catch (e) {
      if (e instanceof GstError && e.isAuth) {
        // Session truly lapsed / unrenewable — needs a fresh OTP.
        await supabase
          .from("gst_credentials")
          .update({ status: "expired", txn_enc: null, sek_enc: null, refresh_lock_at: null, last_error: e.message })
          .eq("user_id", row.user_id)
        expired++
      } else {
        const failures = (row.refresh_failures ?? 0) + 1
        const giveUp = failures >= MAX_REFRESH_FAILURES
        await supabase
          .from("gst_credentials")
          .update({
            refresh_failures: failures,
            refresh_lock_at: null,
            last_error: e instanceof Error ? e.message : String(e),
            ...(giveUp ? { status: "expired" as ConnStatus, txn_enc: null, sek_enc: null } : {}),
          })
          .eq("user_id", row.user_id)
        if (giveUp) expired++
        else failed++
      }
    }
  }

  return { considered: rows.length, refreshed, expired, failed }
}

/** Re-stamp one session's token. Throws GstError("auth_*") if it can't be silently renewed. */
async function refreshOneSession(userId: string): Promise<void> {
  const ctx = await loadContext(userId)
  // loadContext returns null once the token has actually lapsed — too late to
  // silent-refresh (GSTN only re-stamps a still-live session); force re-OTP.
  if (!ctx) throw new GstError("auth_expired", "Session lapsed before refresh; re-OTP required.")

  const session = await getProvider().refreshToken(ctx)

  const supabase = createServerClient()
  const now = new Date().toISOString()
  await supabase
    .from("gst_credentials")
    .update({
      txn_enc: encryptSecret(session.txn),
      sek_enc: session.sek ? encryptSecret(session.sek) : null,
      token_expires_at: session.expiresAt.toISOString(),
      last_refresh_at: now,
      refresh_failures: 0,
      refresh_lock_at: null,
      last_error: null,
      status: "active",
    })
    .eq("user_id", userId)
}

/** Load a live context by GSTIN (bring-up/diag only — diag is CRON_SECRET-gated). */
export async function loadContextByGstin(gstin: string): Promise<TaxpayerContext | null> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gst_credentials")
    .select("user_id")
    .eq("gstin", gstin.trim().toUpperCase())
    .maybeSingle()
  if (!data?.user_id) return null
  return loadContext(data.user_id as string)
}

/** Disconnect: best-effort GSTN logout, then mark revoked + wipe the session. */
export async function disconnect(userId: string): Promise<void> {
  const ctx = await loadContext(userId)
  if (ctx) {
    try {
      await getProvider().logout(ctx)
    } catch {
      // logout is best-effort; we revoke locally regardless
    }
  }
  const supabase = createServerClient()
  await supabase
    .from("gst_credentials")
    .update({ status: "revoked", txn_enc: null, sek_enc: null, token_expires_at: null, pending_otp: false, otp_txn: null })
    .eq("user_id", userId)
}
