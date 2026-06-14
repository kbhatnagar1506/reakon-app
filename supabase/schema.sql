-- =====================================================================
-- Reakon — Unified Supabase Schema (FINAL)
-- Reakon Labs Private Limited
--
-- ---------------------------------------------------------------------
-- HOW TO RUN  (TWO STEPS — read this before pasting):
--
--   STEP 0 (ONE-TIME, via Dashboard, NOT this file):
--     Supabase Dashboard -> Database -> Extensions -> enable "pg_cron".
--     pg_cron on Supabase must live in schema pg_catalog and only works in
--     the `postgres` database; enabling it via the Dashboard is the reliable
--     path. This file ALSO issues `create extension ... with schema pg_catalog`
--     defensively, but if your project cannot create it from SQL, enabling it
--     in the Dashboard first guarantees STEP 1 succeeds.
--
--   STEP 1 (MAIN SCHEMA):
--     SQL Editor -> New Query -> paste this ENTIRE file -> Run.
--     It is IDEMPOTENT (create ... if not exists, do$$ ... duplicate_object
--     guards, on conflict do nothing) so it is safe to re-run.
--
--   STEP 2 (CRON JOBS — run SEPARATELY, AFTER Step 1 commits):
--     The cron.schedule() calls at the very bottom (Section 9) are fenced off
--     in their own clearly-marked block. On a fresh project the `cron` schema
--     may not be visible inside the SAME execution batch that just created the
--     extension (documented Supabase behaviour), so the cron block is wrapped
--     in per-job guards AND you are advised to re-run JUST Section 9 as a second
--     SQL Editor execution if `select * from cron.job;` comes back empty.
--     After running, verify with:  select jobname, schedule from cron.job;
--
-- WE CANNOT run arbitrary DDL via the REST API, so this file is the single
--   source of truth pasted into the SQL Editor. Storage buckets are ALSO
--   created here (insert into storage.buckets ... on conflict do nothing)
--   for reproducibility, even though the app may also create them at runtime
--   via the Storage API with the service_role key.
--
-- SECTION ORDER (dependency-correct):
--   0. Extensions
--   1. Enums
--   2. Shared trigger functions
--   3. Tables
--   4. Indexes
--   5. updated_at triggers + integrity triggers
--   6. RLS (enable + FORCE + revoke; deny-all to anon/authenticated)
--   7. Storage bucket + Storage RLS
--   8. Cleanup / retention functions (DPDP) + cron heartbeat table
--   9. pg_cron schedules  <-- RUN THIS SECTION SEPARATELY (see STEP 2)
--
-- SECURITY MODEL: every table has RLS ENABLED *and* FORCED with ZERO
--   permissive policies => deny-all to anon/authenticated and even to the
--   table owner. ALL access is via the service_role key (server-side only,
--   bypasses RLS) used by lib/supabase/server.ts.
--
-- DPDP Act 2023: right-to-erasure cascades from users(id) ON DELETE CASCADE;
--   ephemeral PII (OTP) is short-lived + auto-purged; retention windows are
--   enforced by pg_cron AND aligned to the published privacy notice
--   (app/privacy/page.tsx). Storage bytes are NOT removed by SQL cascade — a
--   server job must delete the object first (enforced by a guard trigger so an
--   accidental raw DELETE cannot orphan invoice bytes in the bucket).
--
--   DATA-LOCALISATION: the Supabase project is on the Mumbai (ap-south-1)
--   region — all PII (phone, email, name, hashes, OTPs, invoice images, GST
--   data) stays in India. This satisfies the DPDP Act 2023 data localisation
--   requirement and the privacy notice assertion that data does not leave India.
-- =====================================================================


-- =====================================================================
-- 0. EXTENSIONS
-- =====================================================================
-- pgcrypto provides gen_random_uuid() and is enabled by default on Supabase;
-- included here for reproducibility on a fresh project.
create extension if not exists pgcrypto;

-- pg_cron powers the DPDP retention jobs in Section 9. On Supabase it MUST be
-- installed into pg_catalog and only works in the `postgres` database. Prefer
-- enabling it via Dashboard -> Database -> Extensions (STEP 0); this defensive
-- line is a no-op if it is already enabled. If your project forbids creating it
-- from SQL, comment this line out, enable it in the Dashboard, and proceed.
create extension if not exists pg_cron with schema pg_catalog;


-- =====================================================================
-- 1. ENUMS  (do$$ ... duplicate_object guards => re-runnable)
-- =====================================================================

-- Accounts / credentials -------------------------------------------------
do $$ begin
  create type public.user_role as enum ('business_owner', 'ca');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.user_status as enum ('pending', 'active', 'suspended', 'deleted');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.auth_method as enum ('password', 'otp');
exception when duplicate_object then null; end $$;

-- Consent audit trail ----------------------------------------------------
do $$ begin
  create type public.consent_event as enum ('granted', 'withdrawn');
exception when duplicate_object then null; end $$;

-- WhatsApp message log ---------------------------------------------------
do $$ begin
  create type public.wa_direction as enum ('inbound', 'outbound');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.wa_message_type as enum
    ('text', 'template', 'media', 'location', 'interactive');
exception when duplicate_object then null; end $$;

-- Superset covering the outbound lifecycle + inbound terminal state.
-- 'received' is the canonical status for inbound rows.
do $$ begin
  create type public.wa_status as enum
    ('queued', 'sent', 'delivered', 'read', 'failed', 'received');
exception when duplicate_object then null; end $$;

-- Documents / media ------------------------------------------------------
do $$ begin
  create type public.extraction_status as enum
    ('pending', 'processing', 'extracted', 'needs_review', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.document_source as enum ('whatsapp', 'upload');
exception when duplicate_object then null; end $$;


-- =====================================================================
-- 2. SHARED TRIGGER FUNCTIONS
-- =====================================================================

-- One canonical updated_at bumper, reused by every table that has it.
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- DB-enforced OTP send throttle (security review finding #1).
-- Runs BEFORE INSERT on otp_send_log so the cap CANNOT be bypassed by a buggy
-- or removed app-layer check, and concurrent /otp/send requests are serialized
-- by the row locks taken here (closes the TOCTOU the app-only check had).
--   * per phone:  max 5 sends / rolling hour, min 30s gap between sends
--   * per IP:     max 20 sends / rolling hour
-- Tune the literals here in ONE place if product limits change.
create or replace function public.enforce_otp_send_throttle()
returns trigger language plpgsql as $$
declare
  v_phone_count   integer;
  v_last_phone_at timestamptz;
  v_ip_count      integer;
begin
  -- Lock + count this phone's recent sends (FOR UPDATE-style serialization via
  -- advisory lock keyed on the phone so concurrent inserts queue instead of race).
  perform pg_advisory_xact_lock(hashtext('otp_send:' || new.phone));

  select count(*), max(created_at)
    into v_phone_count, v_last_phone_at
    from public.otp_send_log
   where phone = new.phone
     and created_at > now() - interval '1 hour';

  if v_phone_count >= 5 then
    raise exception 'otp_send_throttle: too many OTP sends for this phone in the last hour'
      using errcode = 'check_violation';
  end if;

  if v_last_phone_at is not null and v_last_phone_at > now() - interval '30 seconds' then
    raise exception 'otp_send_throttle: please wait before requesting another OTP'
      using errcode = 'check_violation';
  end if;

  if new.ip_address is not null then
    select count(*) into v_ip_count
      from public.otp_send_log
     where ip_address = new.ip_address
       and created_at > now() - interval '1 hour';
    if v_ip_count >= 20 then
      raise exception 'otp_send_throttle: too many OTP sends from this IP in the last hour'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

-- Guard against orphaning Storage bytes (DPDP erasure-correctness, review).
-- Postgres CASCADE removes the documents row but NOT the object in the 'bills'
-- bucket. This trigger BLOCKS a hard DELETE unless the row's Storage object has
-- been confirmed deleted (storage_deleted_at set) OR the purge job has set the
-- session GUC reakon.allow_document_delete='on' for the current transaction
-- (the sanctioned two-step path: delete object -> set flag -> delete row).
-- It allows the cascade from users only when that same flag is set, so the
-- user-erasure job stays the single sanctioned entry point.
create or replace function public.guard_document_delete()
returns trigger language plpgsql as $$
begin
  if current_setting('reakon.allow_document_delete', true) = 'on' then
    return old;
  end if;
  if old.storage_deleted_at is not null then
    return old;
  end if;
  raise exception
    'documents row % cannot be hard-deleted before its Storage object is removed. '
    'Use the purge job: delete the bucket object, set storage_deleted_at, then delete. '
    'Or set local "reakon.allow_document_delete" = ''on'' in the purge transaction.',
    old.id
    using errcode = 'raise_exception';
end;
$$;


-- =====================================================================
-- 3. TABLES (dependency order)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 3.1 users — single canonical account unifying email+password and
--             phone+OTP paths. One human = one row.
-- ---------------------------------------------------------------------
create table if not exists public.users (
  id              uuid primary key default gen_random_uuid(),

  -- Identity (either path can create the account; at least one must be present)
  email           text,                       -- unique-nullable, stored lowercased
  phone           text,                       -- 10-digit (no country code) OR E.164; unique-nullable
  name            text,

  -- Credentials (Argon2id PHC string; never plaintext; null for OTP-only accounts)
  password_hash   text,

  -- Authorisation / lifecycle
  role            public.user_role   not null default 'business_owner',
  status          public.user_status not null default 'pending',

  -- Verification state (which channels are proven)
  email_verified  boolean not null default false,
  phone_verified  boolean not null default false,

  -- Activity / audit
  last_login_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,                 -- DPDP soft-delete marker before hard purge

  -- Must be reachable by at least one channel
  constraint users_identity_present_chk
    check (email is not null or phone is not null),
  -- Cheap format guards (full validation stays in the app layer)
  constraint users_email_lower_chk
    check (email is null or email = lower(email)),
  -- Accept either 10-digit local (existing convention) or E.164 +<digits>
  constraint users_phone_format_chk
    check (phone is null or phone ~ '^(\+?[0-9]{10,15})$')
);

comment on column public.users.deleted_at is 'DPDP soft-delete marker. request_user_erasure() sets this; the server purge job then deletes Storage objects and hard-deletes the row (cascading sessions/consents/whatsapp_messages/documents) within the 30-day window the privacy notice promises.';

-- ---------------------------------------------------------------------
-- 3.2 sessions — persistent login (opaque-token model). Stores ONLY the
--                sha256 hash of the cookie token. Replaces the stateless
--                HMAC login cookie. Multi-device, revocable, audited.
-- ---------------------------------------------------------------------
create table if not exists public.sessions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,

  -- sha256 of the raw cookie value. The raw token lives ONLY in the
  -- user's HttpOnly cookie, never in the DB.
  token_hash      text not null unique,

  auth_method     public.auth_method not null,   -- how this session was established

  -- Lifecycle: absolute expiry + sliding idle window
  created_at      timestamptz not null default now(),
  last_used_at    timestamptz not null default now(),
  expires_at      timestamptz not null,          -- absolute cap (e.g. now() + 30 days)
  revoked_at      timestamptz,                   -- explicit logout / global sign-out

  -- Audit / device context. ip_address is inet: the app MUST pass a SINGLE
  -- client IP (split X-Forwarded-For and take the first token) — a raw
  -- comma-joined XFF chain will be rejected by the inet type.
  ip_address      inet,
  user_agent      text
);

-- ---------------------------------------------------------------------
-- 3.3 otp_challenges — temporary phone-OTP challenge (replaces the
--     HMAC cookie). Stores an Argon2id hash of the 6-digit code, short
--     TTL, DB-enforced attempt lockout, single-use. Ephemeral PII.
-- ---------------------------------------------------------------------
create table if not exists public.otp_challenges (
  id              uuid primary key default gen_random_uuid(),

  phone           text not null,                 -- 10-digit, no country code (matches storedPhone)
  otp_hash        text not null,                 -- Argon2id PHC string of the 6-digit code; NEVER plaintext

  -- Intent carried from /otp/send so /otp/verify can create the account.
  -- The role is the AUTHORITATIVE value chosen at send time — /otp/verify MUST
  -- read role from HERE and ignore any role in the verify request body
  -- (security review #2: an OTP proves phone control, not authorization to set
  --  role, and re-accepting it on every login lets an attacker flip an account).
  purpose         text not null default 'login'
                    check (purpose in ('login', 'register', 'verify')),
  role            public.user_role not null default 'business_owner',

  -- Anti-abuse
  attempts        smallint not null default 0,   -- failed verify attempts on THIS challenge
  max_attempts    smallint not null default 5,   -- lockout threshold

  -- Lifecycle (short-lived: TTL ~10 min)
  expires_at      timestamptz not null,
  consumed_at     timestamptz,                   -- set once verified => single-use
  created_at      timestamptz not null default now(),

  -- Audit for DPDP / abuse forensics (single client IP — see sessions note)
  ip_address      inet,
  user_agent      text,

  constraint otp_challenges_phone_format_chk check (phone ~ '^[0-9]{10}$'),
  constraint otp_challenges_attempts_chk     check (attempts >= 0 and attempts <= max_attempts)
);

comment on table  public.otp_challenges          is 'Short-lived WhatsApp OTP challenges. otp_hash = Argon2id PHC string of the 6-digit code. Single-use, TTL ~10min, 5-attempt lockout. Service-role only. Cross-challenge brute-force is capped by the DB-enforced send throttle on otp_send_log (enforce_otp_send_throttle trigger), so a fresh resend cannot reset the effective guess budget.';
comment on column public.otp_challenges.otp_hash is 'Argon2id hash (@node-rs/argon2). NEVER store or log the plaintext OTP.';
comment on column public.otp_challenges.role     is 'AUTHORITATIVE role captured at /otp/send. /otp/verify must use this, never the verify request body.';

-- ---------------------------------------------------------------------
-- 3.4 otp_send_log — append-only audit + throttle ledger of every
--     /otp/send call. Drives resend throttling + per-IP rate limiting
--     via the BEFORE INSERT trigger enforce_otp_send_throttle (DB-enforced,
--     not app-only). Purged after ~72h.
-- ---------------------------------------------------------------------
create table if not exists public.otp_send_log (
  id              uuid primary key default gen_random_uuid(),
  phone           text not null,
  purpose         text not null default 'login'
                    check (purpose in ('login', 'register', 'verify')),
  ip_address      inet,                          -- single client IP (see sessions note)
  user_agent      text,
  twilio_sid      text,                          -- Twilio SID of the OTP WhatsApp (correlate w/ whatsapp_messages)
  created_at      timestamptz not null default now(),

  constraint otp_send_log_phone_format_chk check (phone ~ '^[0-9]{10}$')
);

comment on table public.otp_send_log is 'Append-only OTP send ledger. The enforce_otp_send_throttle BEFORE INSERT trigger DB-enforces the resend throttle (>=30s gap, max 5/phone/hr) + per-IP rate limit (max 20/IP/hr). Purged by pg_cron after ~72h.';

-- ---------------------------------------------------------------------
-- 3.5 consents — DPDP Act 2023 consent audit trail. APPEND-ONLY event
--     log: one row per grant OR withdrawal, with the policy/notice version
--     and locale that was in force, so you can always prove WHAT a principal
--     agreed to and WHEN (and when they withdrew). Cascades on user erasure.
-- ---------------------------------------------------------------------
create table if not exists public.consents (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  -- Per-consent event (immutable audit). A withdrawal is a NEW row, not an UPDATE.
  event               public.consent_event not null default 'granted',

  -- The three DPDP consents captured at registration (app/page.tsx).
  -- Snapshot of the state asserted in THIS event.
  consent_terms       boolean not null default false,   -- terms & conditions
  consent_gst_data    boolean not null default false,   -- GSTR-2A/2B via MasterGST (Tera Software)
  consent_whatsapp    boolean not null default false,   -- WhatsApp service communication (opt out via STOP)

  -- Provenance of THIS consent record — required to prove informed consent.
  consent_version     text not null default 'v1.0',     -- privacy/terms notice version agreed to
  notice_locale       text,                             -- e.g. 'en-IN'
  ip_address          inet,                             -- single client IP (see sessions note)
  user_agent          text,

  -- Event time. consented_at kept for backward-compat = the grant/withdraw time.
  consented_at        timestamptz not null default now(),
  created_at          timestamptz not null default now()
);

comment on table public.consents is 'APPEND-ONLY DPDP consent event log. Insert a new row on every grant/withdrawal; never UPDATE. consent_version pins the notice text agreed to (DPDP s.5/s.6 informed consent). Withdrawal = a row with event=''withdrawn''.';

-- ---------------------------------------------------------------------
-- 3.6 whatsapp_messages — single source of truth for every WhatsApp
--     message in BOTH directions. Outbound rows inserted on Twilio API
--     call, UPDATEd by status callbacks (matched on twilio_sid). Inbound
--     rows inserted by the inbound webhook with status='received'.
--     Media bytes live in documents (1 message -> many documents).
-- ---------------------------------------------------------------------
create table if not exists public.whatsapp_messages (
  id                uuid primary key default gen_random_uuid(),

  -- Who / which direction
  direction         public.wa_direction not null,
  user_id           uuid references public.users(id) on delete cascade,
                      -- nullable: unknown sender before registration; DPDP
                      -- erasure cascades when the user is deleted.
  wa_phone          text not null,        -- E.164, e.g. +919810222569 (no 'whatsapp:' prefix)

  -- Twilio identity / idempotency
  twilio_sid        text unique,          -- Twilio MessageSid (SMxxxx / MMxxxx). Unique => status
                                          -- callbacks update the correct row; nullable only for the
                                          -- brief window before the API call returns.
  conversation_sid  text,                 -- optional Twilio Conversations grouping
  conversation_key  text,                 -- our own grouping key (defaults to wa_phone)

  -- Content
  message_type      public.wa_message_type not null default 'text',
  body              text,                 -- text/body (nullable for pure media)
  template_sid      text,                 -- Twilio Content Template SID (HXxxxx) for outbound templates
  template_variables jsonb,               -- contentVariables — MUST be REDACTED for OTP sends (see trigger)
  num_media         smallint not null default 0,  -- mirrors Twilio NumMedia; documents link via FK

  -- Delivery / status
  status            public.wa_status not null,
  error_code        integer,              -- Twilio error code on failure (e.g. 63016, 21610)
  error_message     text,

  -- Direction-appropriate timestamps (set as lifecycle events arrive)
  queued_at         timestamptz,
  sent_at           timestamptz,
  delivered_at      timestamptz,
  read_at           timestamptz,
  received_at       timestamptz,          -- inbound only

  -- Audit. raw_payload holds the full Twilio webhook/callback body; the app
  -- MUST scrub the OTP from it before insert (see lib/whatsapp). Auto-nulled
  -- after 90d by cron; the whole row is purged after 3y (privacy notice line 82).
  raw_payload       jsonb,
  ip_address        inet,                 -- optional source IP (single client IP); purged after 12m
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  -- Integrity guards
  constraint wa_inbound_received_status_chk
    check (direction <> 'inbound' or status = 'received'),
  constraint wa_failed_has_error_chk
    check (status <> 'failed' or error_code is not null or error_message is not null),
  -- Belt-and-suspenders OTP-leak guard (security review): if template_variables
  -- contains a plain 6-digit value under key "1", reject. The app should store
  -- the redacted sentinel {"1":"******"} or null for OTP template sends.
  constraint wa_no_plain_otp_in_template_chk
    check (
      template_variables is null
      or (template_variables ->> '1') is null
      or (template_variables ->> '1') !~ '^[0-9]{6}$'
    )
);

comment on column public.whatsapp_messages.template_variables is 'contentVariables JSON. MUST be redacted for OTP template sends (store {"1":"******"} or null). A CHECK rejects a plain 6-digit value under key "1" so the OTP can never be persisted here.';
comment on column public.whatsapp_messages.raw_payload is 'Full Twilio body. The app MUST strip the OTP/contentVariables before insert. Auto-nulled after 90d; whole row purged after 3y.';

-- ---------------------------------------------------------------------
-- 3.7 documents — canonical record for every bill/media file (WhatsApp
--     inbound media OR web upload). Supersedes the first-draft bills
--     table. Stores a POINTER to bytes in Storage (never the bytes),
--     dedupe hash, provenance, and extracted GST data.
-- ---------------------------------------------------------------------
create table if not exists public.documents (
  id                uuid primary key default gen_random_uuid(),

  -- Ownership (DPDP: every byte is tied to a data principal for erasure).
  user_id           uuid not null references public.users(id) on delete cascade,

  -- Provenance: the WhatsApp message that delivered this media, if any.
  -- Nullable (web uploads have no message); ON DELETE SET NULL so purging
  -- old messages does not orphan-delete the document itself.
  message_id        uuid references public.whatsapp_messages(id) on delete set null,

  -- ---- Storage pointer (bytes live in Supabase Storage, not here) ----
  storage_bucket    text not null default 'bills'
                      check (storage_bucket in ('bills')),
  -- Path convention: <user_id>/<document_id>-<sanitised_filename>
  storage_path      text not null,
  -- Set by the purge job once the bucket object is confirmed deleted. The
  -- guard_document_delete trigger refuses a hard DELETE until this is set
  -- (or the purge GUC flag is on), so an accidental SQL delete cannot orphan
  -- invoice bytes in the bucket (DPDP erasure-correctness).
  storage_deleted_at timestamptz,

  original_filename text,                          -- as received (may be null for WA media)
  mime_type         text not null
                      check (mime_type in (
                        'image/jpeg','image/png','image/webp','image/heic',
                        'application/pdf'
                      )),
  size_bytes        bigint not null
                      check (size_bytes > 0 and size_bytes <= 26214400), -- 25 MB cap
  -- SHA-256 of the file bytes, lowercase hex (64 chars) — dedupe + integrity.
  sha256            char(64)
                      check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  source            public.document_source not null default 'whatsapp',

  -- ---- GST extraction fields (curated) ----
  seller_gstin      text check (seller_gstin is null or seller_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  buyer_gstin       text check (buyer_gstin  is null or buyer_gstin  ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  invoice_number    text,
  invoice_date      date    check (invoice_date is null or invoice_date <= current_date),
  taxable_value     numeric(14,2) check (taxable_value is null or taxable_value >= 0),
  igst              numeric(14,2) check (igst is null or igst >= 0),
  cgst              numeric(14,2) check (cgst is null or cgst >= 0),
  sgst              numeric(14,2) check (sgst is null or sgst >= 0),
  total             numeric(14,2) check (total is null or total >= 0),
  itc_eligible      boolean,                       -- null = undetermined
  extraction_status public.extraction_status not null default 'pending',
  -- Raw extractor output (full OCR/LLM JSON, confidence, line items, errors).
  -- DATA-MINIMISATION (privacy notice line 150): this is the bulky extractor
  -- payload, NOT the channel for sending PII to third parties — the AI request
  -- path strips GSTIN/business-name/PII per the notice. Consider purging this
  -- column sooner than the 7y document window (it is not needed for ITC proof).
  extracted_json    jsonb not null default '{}'::jsonb,

  -- ---- DPDP retention ----
  -- Default = created_at + 7 years (CGST Act s.36; matches privacy notice
  -- lines 64/201). When an account is erased, request_user_erasure() re-anchors
  -- retain_until to deleted_at + 7y for that user's still-required financial
  -- records, per "duration of account + 7 years post-termination".
  retain_until      timestamptz,
  deleted_at        timestamptz,                   -- soft delete (erasure request marker)

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  -- One physical file may only be registered once per bucket.
  constraint documents_bucket_path_uniq unique (storage_bucket, storage_path)
);

comment on column public.documents.retain_until is 'DPDP/CGST retention deadline. Default created_at + 7y; re-anchored to deleted_at + 7y at account erasure so financial records survive the legally-required window (notice lines 64/201).';
comment on column public.documents.extracted_json is 'Raw extractor output only. Per privacy notice line 150 the AI request path must strip GSTIN/business-name/PII; do not use this as a PII egress channel. Eligible for earlier purge than the 7y financial window.';


-- =====================================================================
-- 4. INDEXES
-- =====================================================================

-- users ----------------------------------------------------------------
-- Case-insensitive unique email; NULLs allowed & not de-duplicated.
create unique index if not exists users_email_unique_idx
  on public.users (lower(email)) where email is not null;
-- Unique phone; NULLs allowed.
create unique index if not exists users_phone_unique_idx
  on public.users (phone) where phone is not null;
create index if not exists users_status_idx     on public.users (status);
create index if not exists users_role_idx       on public.users (role);
create index if not exists users_last_login_idx on public.users (last_login_at desc);
-- Drives the user-erasure purge job.
create index if not exists users_deleted_idx    on public.users (deleted_at) where deleted_at is not null;

-- sessions -------------------------------------------------------------
create index if not exists sessions_user_idx    on public.sessions (user_id);
create index if not exists sessions_expires_idx on public.sessions (expires_at);
-- Partial index over live sessions for fast token validation.
create index if not exists sessions_active_idx
  on public.sessions (token_hash) where revoked_at is null;

-- otp_challenges -------------------------------------------------------
-- At most ONE live (unconsumed) challenge per phone; a fresh send
-- expire-then-inserts. (Partial on consumed_at IS NULL — immutable predicate;
-- verify path also filters expires_at.)
create unique index if not exists otp_live_per_phone_idx
  on public.otp_challenges (phone) where consumed_at is null;
create index if not exists otp_phone_created_idx on public.otp_challenges (phone, created_at desc);
create index if not exists otp_expires_idx       on public.otp_challenges (expires_at);
create index if not exists otp_ip_created_idx    on public.otp_challenges (ip_address, created_at desc);

-- otp_send_log ---------------------------------------------------------
create index if not exists otp_send_log_phone_created_idx on public.otp_send_log (phone, created_at desc);
create index if not exists otp_send_log_ip_created_idx    on public.otp_send_log (ip_address, created_at desc);

-- consents -------------------------------------------------------------
create index if not exists consents_user_idx         on public.consents (user_id);
create index if not exists consents_user_version_idx on public.consents (user_id, consent_version);
create index if not exists consents_event_idx        on public.consents (user_id, event, consented_at desc);

-- whatsapp_messages ----------------------------------------------------
create index if not exists idx_wa_messages_user_created
  on public.whatsapp_messages (user_id, created_at desc);
create index if not exists idx_wa_messages_conversation
  on public.whatsapp_messages (conversation_key, created_at desc);
create index if not exists idx_wa_messages_phone
  on public.whatsapp_messages (wa_phone, created_at desc);
create index if not exists idx_wa_messages_direction_status
  on public.whatsapp_messages (direction, status);
create index if not exists idx_wa_messages_failed
  on public.whatsapp_messages (created_at desc) where status = 'failed';
-- Drives the 3y retention purge and 90d raw_payload scrub.
create index if not exists idx_wa_messages_created on public.whatsapp_messages (created_at);

-- documents ------------------------------------------------------------
create index if not exists documents_user_idx         on public.documents (user_id);
create index if not exists documents_message_idx      on public.documents (message_id);
create index if not exists documents_status_idx       on public.documents (extraction_status);
create index if not exists documents_created_idx      on public.documents (created_at);
create index if not exists documents_retain_idx       on public.documents (retain_until) where deleted_at is null;
-- Drives the Storage-first purge job: rows soft-deleted or past retain_until
-- whose bytes are not yet removed.
create index if not exists documents_purge_idx
  on public.documents (retain_until) where storage_deleted_at is null;
-- Per-user content dedupe: same bytes from the same user only once (ignores soft-deleted).
create unique index if not exists documents_user_sha_uniq
  on public.documents (user_id, sha256) where sha256 is not null and deleted_at is null;
create index if not exists documents_seller_gstin_idx on public.documents (seller_gstin) where seller_gstin is not null;
-- GIN for querying inside the raw extractor payload.
create index if not exists documents_extracted_gin    on public.documents using gin (extracted_json);


-- =====================================================================
-- 5. TRIGGERS (updated_at bumpers + integrity guards)
-- =====================================================================

-- updated_at bumpers ---------------------------------------------------
drop trigger if exists trg_users_updated_at on public.users;
create trigger trg_users_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();

drop trigger if exists trg_wa_messages_updated_at on public.whatsapp_messages;
create trigger trg_wa_messages_updated_at
  before update on public.whatsapp_messages
  for each row execute function public.set_updated_at();

drop trigger if exists trg_documents_updated_at on public.documents;
create trigger trg_documents_updated_at
  before update on public.documents
  for each row execute function public.set_updated_at();

-- OTP send throttle (DB-enforced) --------------------------------------
drop trigger if exists trg_otp_send_throttle on public.otp_send_log;
create trigger trg_otp_send_throttle
  before insert on public.otp_send_log
  for each row execute function public.enforce_otp_send_throttle();

-- Storage-orphan guard on document hard-delete -------------------------
drop trigger if exists trg_guard_document_delete on public.documents;
create trigger trg_guard_document_delete
  before delete on public.documents
  for each row execute function public.guard_document_delete();


-- =====================================================================
-- 6. ROW LEVEL SECURITY  (deny-all to anon/authenticated; FORCED everywhere)
-- Every table: RLS ENABLED + FORCED, ZERO permissive policies. service_role
-- (used by lib/supabase/server.ts) bypasses RLS and retains full access.
-- The anon key (exposed in the browser) can never touch these tables, and
-- FORCE means even the table owner is subject to RLS (defense-in-depth for
-- credential/PII tables, per security review).
-- =====================================================================
alter table public.users             enable row level security;
alter table public.sessions          enable row level security;
alter table public.otp_challenges    enable row level security;
alter table public.otp_send_log      enable row level security;
alter table public.consents          enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.documents         enable row level security;

alter table public.users             force row level security;
alter table public.sessions          force row level security;
alter table public.otp_challenges    force row level security;
alter table public.otp_send_log      force row level security;
alter table public.consents          force row level security;
alter table public.whatsapp_messages force row level security;
alter table public.documents         force row level security;

-- Explicitly strip any default grants to anon/authenticated (reproducibility).
revoke all on public.users             from anon, authenticated;
revoke all on public.sessions          from anon, authenticated;
revoke all on public.otp_challenges    from anon, authenticated;
revoke all on public.otp_send_log      from anon, authenticated;
revoke all on public.consents          from anon, authenticated;
revoke all on public.whatsapp_messages from anon, authenticated;
revoke all on public.documents         from anon, authenticated;


-- =====================================================================
-- 7. STORAGE: private 'bills' bucket + Storage RLS
-- Bucket holds raw bill/invoice bytes (images + PDF). public=false:
-- no direct URLs. The server (service_role) writes objects and mints
-- short-lived signed URLs (60-300s) for reads. anon has NO Storage access.
-- IDOR NOTE (security review): RLS is bypassed by service_role, so the app
-- MUST verify the requesting session's user_id owns the document BEFORE
-- minting a signed URL, and must content-sniff bytes (magic number) rather
-- than trust the declared MIME from Twilio media.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bills', 'bills', false, 26214400,
  array['image/jpeg','image/png','image/webp','image/heic','application/pdf']
)
on conflict (id) do nothing;

-- Storage RLS: grant ALL only to service_role for bucket_id='bills'.
-- No anon/authenticated policies => clients must use server-issued signed URLs.
do $$ begin
  create policy "bills_service_all" on storage.objects
    for all to service_role
    using (bucket_id = 'bills')
    with check (bucket_id = 'bills');
exception when duplicate_object then null; end $$;


-- =====================================================================
-- 8. CLEANUP / RETENTION (DPDP data-minimisation) + cron heartbeat
-- =====================================================================

-- 8.0 Heartbeat: each purge fn records its last run so a stalled retention
-- job (itself a DPDP violation) can be detected by monitoring instead of
-- failing silently. Query: select * from public.cron_heartbeat order by last_run_at;
create table if not exists public.cron_heartbeat (
  job_name     text primary key,
  last_run_at  timestamptz not null default now(),
  rows_affected bigint
);
alter table public.cron_heartbeat enable row level security;
alter table public.cron_heartbeat force row level security;
revoke all on public.cron_heartbeat from anon, authenticated;

create or replace function public.touch_heartbeat(p_job text, p_rows bigint)
returns void language sql as $$
  insert into public.cron_heartbeat (job_name, last_run_at, rows_affected)
  values (p_job, now(), p_rows)
  on conflict (job_name)
  do update set last_run_at = now(), rows_affected = excluded.rows_affected;
$$;

-- 8.1 Functions -------------------------------------------------------

-- Purge expired/consumed OTP challenges (ephemeral PII).
create or replace function public.purge_otp_challenges()
returns void language plpgsql as $$
declare n bigint;
begin
  delete from public.otp_challenges
   where (expires_at < now() - interval '15 minutes')
      or (consumed_at is not null and consumed_at < now() - interval '15 minutes');
  get diagnostics n = row_count;
  perform public.touch_heartbeat('reakon-otp-cleanup', n);
end;
$$;

-- Purge the OTP send ledger after 72h (abuse forensics window).
create or replace function public.purge_otp_send_log()
returns void language plpgsql as $$
declare n bigint;
begin
  delete from public.otp_send_log where created_at < now() - interval '72 hours';
  get diagnostics n = row_count;
  perform public.touch_heartbeat('reakon-otp-sendlog-cleanup', n);
end;
$$;

-- Purge expired sessions; keep revoked ones 7d for audit then drop.
create or replace function public.purge_expired_sessions()
returns void language plpgsql as $$
declare n bigint;
begin
  delete from public.sessions
   where expires_at < now()
      or (revoked_at is not null and revoked_at < now() - interval '7 days');
  get diagnostics n = row_count;
  perform public.touch_heartbeat('reakon-session-cleanup', n);
end;
$$;

-- Scrub bulky/PII-laden raw webhook bodies from old messages (keeps the
-- lightweight audit row). Bodies/financial data retained for ITC disputes
-- until the row itself is purged at 3y.
create or replace function public.scrub_wa_raw_payload()
returns void language plpgsql as $$
declare n bigint;
begin
  update public.whatsapp_messages
     set raw_payload = null
   where raw_payload is not null
     and created_at < now() - interval '90 days';
  get diagnostics n = row_count;
  perform public.touch_heartbeat('reakon-wa-scrub-rawpayload', n);
end;
$$;

-- Purge WhatsApp messages after 3 years (privacy notice line 82,
-- Communications Data retention). documents.message_id is ON DELETE SET NULL,
-- so old bills are NOT deleted with their delivering message (correct for ITC
-- dispute history) — only the message audit row goes.
create or replace function public.purge_old_wa_messages()
returns void language plpgsql as $$
declare n bigint;
begin
  delete from public.whatsapp_messages
   where created_at < now() - interval '3 years';
  get diagnostics n = row_count;
  perform public.touch_heartbeat('reakon-wa-retention', n);
end;
$$;

-- Null out IP addresses older than 12 months (privacy notice line 76 —
-- usage/technical data incl. IP capped at 12 months). The short-lived OTP and
-- session tables already drop their IPs via their own purges; this covers the
-- long-lived consents + whatsapp_messages IP columns.
create or replace function public.purge_old_ip_addresses()
returns void language plpgsql as $$
declare n1 bigint; n2 bigint;
begin
  update public.consents
     set ip_address = null
   where ip_address is not null and consented_at < now() - interval '12 months';
  get diagnostics n1 = row_count;
  update public.whatsapp_messages
     set ip_address = null
   where ip_address is not null and created_at < now() - interval '12 months';
  get diagnostics n2 = row_count;
  perform public.touch_heartbeat('reakon-ip-retention', n1 + n2);
end;
$$;

-- Backfill retain_until for documents missing it (7y ~ CGST Act s.36 record-
-- keeping; matches privacy notice lines 64/201). Soft-deleted rows are left for
-- the Storage-first purge job.
create or replace function public.backfill_document_retention()
returns void language plpgsql as $$
declare n bigint;
begin
  update public.documents
     set retain_until = created_at + interval '7 years'
   where retain_until is null and deleted_at is null;
  get diagnostics n = row_count;
  perform public.touch_heartbeat('reakon-documents-retention-backfill', n);
end;
$$;

-- Right-to-erasure helper (DPDP s.12), DOCUMENT scope: soft-mark a single
-- document eligible for purge. The application (service_role) must then delete
-- the Storage object via the Storage API, set storage_deleted_at, and finally
-- hard-delete the row — Postgres cascade does NOT remove Storage objects, and
-- guard_document_delete() will block a premature hard-delete.
create or replace function public.request_document_erasure(p_document_id uuid)
returns void language sql as $$
  update public.documents
     set deleted_at   = now(),
         retain_until = now()
   where id = p_document_id;
$$;

-- Right-to-erasure helper (DPDP s.12), USER scope. Soft-marks the user, revokes
-- sessions immediately, and re-anchors financial-document retention to
-- deleted_at + 7y (CGST). The SERVER purge job (app/api/cron/purge-data) then:
--   (1) for each of the user's documents past retain_until OR with deleted_at:
--       delete the Storage object, set storage_deleted_at;
--   (2) set local "reakon.allow_document_delete" = 'on' and hard-delete the
--       user row, letting the FK CASCADE remove sessions/consents/
--       whatsapp_messages/documents — all within the 30-day notice window.
-- Financial documents still inside their 7y window are retained (legal carve-out
-- in privacy notice line 201) until that window lapses, then purged the same way.
create or replace function public.request_user_erasure(p_user_id uuid)
returns void language plpgsql as $$
begin
  update public.users
     set deleted_at = now(),
         status     = 'deleted'
   where id = p_user_id;

  update public.sessions
     set revoked_at = now()
   where user_id = p_user_id and revoked_at is null;

  -- Re-anchor still-required financial records to deletion + 7y (CGST).
  update public.documents
     set retain_until = now() + interval '7 years'
   where user_id = p_user_id and deleted_at is null;
end;
$$;


-- =====================================================================
-- 9. pg_cron SCHEDULES
-- =====================================================================
-- !!! RUN THIS SECTION AS A SEPARATE SQL EDITOR EXECUTION (see STEP 2 up top) !!!
-- On a fresh project the `cron` schema may not be visible inside the same batch
-- that created the extension. Each schedule is wrapped in its own guarded block
-- (distinct $j$ dollar-quote tag for the inner command) so a missing-schema /
-- duplicate-name error here can never abort the file — but if `select * from
-- cron.job;` is empty after a combined run, just re-run Section 9 on its own.
--
-- Idempotent: unschedule a same-named job if present, then (re)create.
-- The DOCUMENT/USER hard-purge is intentionally NOT a SQL cron delete (a blind
-- delete would orphan bucket bytes / be blocked by guard_document_delete). It is
-- driven by a server job (app/api/cron/purge-data) that deletes Storage objects
-- first; see the implementation plan.

do $$ begin
  perform cron.unschedule('reakon-otp-cleanup');
exception when others then null; end $$;
do $$ begin
  perform cron.schedule('reakon-otp-cleanup', '*/5 * * * *',
    $j$ select public.purge_otp_challenges(); $j$);
exception when others then null; end $$;

do $$ begin
  perform cron.unschedule('reakon-otp-sendlog-cleanup');
exception when others then null; end $$;
do $$ begin
  perform cron.schedule('reakon-otp-sendlog-cleanup', '17 * * * *',
    $j$ select public.purge_otp_send_log(); $j$);
exception when others then null; end $$;

do $$ begin
  perform cron.unschedule('reakon-session-cleanup');
exception when others then null; end $$;
do $$ begin
  perform cron.schedule('reakon-session-cleanup', '0 * * * *',
    $j$ select public.purge_expired_sessions(); $j$);
exception when others then null; end $$;

do $$ begin
  perform cron.unschedule('reakon-wa-scrub-rawpayload');
exception when others then null; end $$;
do $$ begin
  perform cron.schedule('reakon-wa-scrub-rawpayload', '30 3 * * *',
    $j$ select public.scrub_wa_raw_payload(); $j$);
exception when others then null; end $$;

do $$ begin
  perform cron.unschedule('reakon-wa-retention');
exception when others then null; end $$;
do $$ begin
  perform cron.schedule('reakon-wa-retention', '40 3 * * *',
    $j$ select public.purge_old_wa_messages(); $j$);
exception when others then null; end $$;

do $$ begin
  perform cron.unschedule('reakon-ip-retention');
exception when others then null; end $$;
do $$ begin
  perform cron.schedule('reakon-ip-retention', '50 3 * * *',
    $j$ select public.purge_old_ip_addresses(); $j$);
exception when others then null; end $$;

do $$ begin
  perform cron.unschedule('reakon-documents-retention-backfill');
exception when others then null; end $$;
do $$ begin
  perform cron.schedule('reakon-documents-retention-backfill', '47 3 * * *',
    $j$ select public.backfill_document_retention(); $j$);
exception when others then null; end $$;


-- =====================================================================
-- MIGRATION NOTE (first-draft -> this schema):
--   * The old public.bills table is SUPERSEDED by public.documents. If you
--     have live data, migrate it (storage_path, file_name->original_filename,
--     mime_type, gstin_seller->seller_gstin, invoice_*, taxable_value, igst,
--     cgst, sgst, itc_eligible, status->extraction_status) THEN
--     `drop table public.bills;`. This file does NOT drop it automatically to
--     avoid data loss — do it deliberately after cutover.
--   * users gains email/name/password_hash/status/verification/updated_at/
--     deleted_at. consents gains event/consent_version/notice_locale/
--     user_agent and ip_address changes type to inet. On a fresh project this
--     file creates everything; on an existing project add new columns via
--     ALTER TABLE (see implementation plan).
-- =====================================================================
