-- =====================================================================
-- GST connector — taxpayer session credentials (Phase 2: consent/OAuth).
--
-- One GST connection per user (v1). Holds the WhiteBooks/GSTN session so the
-- connector can read GSTR-2A/2B on the taxpayer's behalf.
--
-- Mirrors supabase/schema.sql conventions EXACTLY:
--   * uuid PK default gen_random_uuid()
--   * timestamptz created_at/updated_at + shared public.set_updated_at() trigger
--   * RLS ENABLED + FORCED, ZERO policies => deny-all to anon/authenticated;
--     ALL access via the service-role client (lib/supabase/server.ts)
--   * FK to public.users(id) ON DELETE CASCADE (DPDP erasure)
--   * re-runnable: IF NOT EXISTS + do$$ duplicate_object guards
--
-- TOKEN-AT-REST: the session credential is the GSTN `txn` (per WhiteBooks' API
-- demo, the txn is what's valid ~6h and sent on every call). It is stored
-- ENCRYPTED (AES-256-GCM, lib/gst/crypto.ts, key = env GST_TOKEN_ENC_KEY) as the
-- "v1.kid.iv.tag.ct" text envelope. gst_username is PII => also encrypted.
-- gstin/state_cd stay plaintext (needed for lookup/headers, not secret).
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- users.gst_username — the taxpayer's GST PORTAL login username (header on every
-- authenticated call). gstin/legal_name already exist from 20260616.
alter table public.users add column if not exists gst_username text;

-- Per-user GST session lifecycle.
do $$ begin
  create type public.gst_conn_status as enum
    ('none', 'pending_otp', 'active', 'expired', 'revoked');
exception when duplicate_object then null; end $$;

create table if not exists public.gst_credentials (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.users(id) on delete cascade,

  -- Taxpayer identity (plaintext: needed as headers / for lookup)
  gstin              text not null,
  state_cd           text not null,                 -- = left(gstin,2), derived in app

  -- PII / secrets at rest (AES-256-GCM text envelope)
  gst_username_enc   text,                          -- taxpayer GST portal username
  txn_enc            text,                          -- the live session credential (~6h)
  sek_enc            text,                          -- session enc key, if GSP returns one

  status             public.gst_conn_status not null default 'none',
  token_expires_at   timestamptz,                   -- when the txn session lapses (~6h)
  session_started_at timestamptz,                   -- first successful auth (drives the ~30d ceiling)
  last_refresh_at    timestamptz,
  refresh_lock_at    timestamptz,                   -- atomic claim for the refresh sweep
  refresh_failures   int not null default 0,

  -- In-flight OTP relay state (pending_otp -> active)
  pending_otp        boolean not null default false,
  otp_txn            text,                          -- txn from otprequest, awaiting OTP
  otp_requested_at   timestamptz,

  -- Which consent event authorised this connection (must name WhiteBooks, v2.0+)
  consent_id         uuid references public.consents(id) on delete set null,

  last_error         text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  unique (user_id)
);

-- RLS: enable + FORCE + zero policies => deny-all (service-role bypasses).
alter table public.gst_credentials enable row level security;
alter table public.gst_credentials force row level security;
revoke all on public.gst_credentials from anon, authenticated;

-- Refresh sweep: find sessions about to expire.
create index if not exists idx_gst_cred_refresh
  on public.gst_credentials (token_expires_at) where status = 'active';
-- Pending-OTP lookup (inbound webhook disambiguation).
create index if not exists idx_gst_cred_pending_otp
  on public.gst_credentials (user_id) where pending_otp = true;

drop trigger if exists trg_gst_credentials_updated_at on public.gst_credentials;
create trigger trg_gst_credentials_updated_at
  before update on public.gst_credentials
  for each row execute function public.set_updated_at();
