-- =====================================================================
-- GST connector schema (WhiteBooks GSP): credentials/session, GSTR-2B
-- snapshots, reconciliation results, and IMS action audit.
--
-- Mirrors the existing conventions in supabase/schema.sql exactly:
--   * uuid PK default gen_random_uuid()
--   * timestamptz created_at/updated_at + shared public.set_updated_at() trigger
--   * service-role-only access; RLS ENABLED + FORCED as defence-in-depth
--     (Supabase Auth is unused, auth.uid() is null — the app reaches these
--     tables ONLY via lib/supabase/server.ts service-role client)
--   * FKs to public.users(id) ON DELETE CASCADE (DPDP erasure correctness)
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand. Re-runnable (IF NOT EXISTS / duplicate_object guards).
--
-- TOKEN-AT-REST: auth/refresh tokens are stored ENCRYPTED. We do NOT use
-- pgcrypto (that would put the key in the DB / in SQL logs). The app encrypts
-- with AES-256-GCM via node:crypto BEFORE insert, using a 32-byte key from the
-- new Heroku env var GST_TOKEN_ENC_KEY (base64). Ciphertext is stored as bytea
-- in the layout nonce(12) || ciphertext || authtag(16). The DB never sees
-- plaintext or the key. (No app-side enc helper exists yet — lib/gst/crypto.ts
-- is a Phase-2 deliverable; mirror lib/argon2.ts's "secret never logged" stance.)
-- =====================================================================


-- =====================================================================
-- 1. ENUMS  (do$$ ... duplicate_object guards => re-runnable)
-- =====================================================================

-- Per-user GST session lifecycle.
--   pending_otp : OTP requested (txn issued), authtoken not yet exchanged
--   active      : valid auth token (refreshed silently < 6h)
--   expired     : refresh chain broke / 6h lapsed; needs re-OTP (WhatsApp prompt)
--   revoked     : taxpayer logged out / consent withdrawn / account erasure
do $$ begin
  create type public.gst_session_status as enum
    ('pending_otp', 'active', 'expired', 'revoked');
exception when duplicate_object then null; end $$;

-- GSTR-2B snapshot fetch lifecycle.
--   pending     : gen2b requested, awaiting generation (RET2B1023 = retry)
--   generating  : GSTN reports still generating
--   ready       : /gstr2b/all fetched + persisted
--   no_data     : RET2B1016 = no data for the period
--   error       : non-retryable API/parse failure
do $$ begin
  create type public.gstr2b_snapshot_status as enum
    ('pending', 'generating', 'ready', 'no_data', 'error');
exception when duplicate_object then null; end $$;

-- Reconciliation outcome buckets (reference §7).
do $$ begin
  create type public.recon_bucket as enum (
    'matched',           -- exact match books <-> 2B
    'probable',          -- fuzzy match within tolerance (invoice-no/date/rounding)
    'missing_in_2b',     -- in books, NOT in 2B (vendor didn't file -> ITC at risk)
    'missing_in_books',  -- in 2B, NOT in books (un-captured purchase)
    'value_mismatch',    -- matched key, taxable/tax beyond tolerance
    'gstin_mismatch',    -- same invoice, supplier GSTIN differs
    'date_variance',     -- matched, date outside tolerance (month-end carryover)
    'duplicate',         -- same invoice captured/filed twice
    'blocked_credit',    -- Section 17(5) ineligible
    'rcm'                -- reverse-charge supply
  );
exception when duplicate_object then null; end $$;

-- ITC eligibility tag for a reconciled invoice (reference §7 / §8).
do $$ begin
  create type public.itc_eligibility as enum
    ('eligible', 'ineligible', 'hold');
exception when duplicate_object then null; end $$;

-- IMS action flag. A/R/P are GSTN's codes; 'D' = system DEEMED ACCEPTED
-- (no action by the 14th); 'no_action' = reset to none (IMS supports reset).
do $$ begin
  create type public.ims_action_flag as enum ('A', 'R', 'P', 'D', 'no_action');
exception when duplicate_object then null; end $$;

-- Delivery state of an IMS action through the GSP API.
do $$ begin
  create type public.ims_action_status as enum
    ('pending', 'sent', 'confirmed', 'failed');
exception when duplicate_object then null; end $$;


-- =====================================================================
-- 2. gst_credentials — per-user GST session state (one live session per
--    (user, gstin)). Tokens stored ENCRYPTED (bytea, AES-256-GCM, app-side).
--    The taxpayer's consent to connect is the existing append-only
--    public.consents row (consent_gst_data=true); we FK the specific
--    authorising consent event so the link is auditable / withdrawable.
-- =====================================================================
create table if not exists public.gst_credentials (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  -- Taxpayer identity used in WhiteBooks headers (reference §3.4).
  gstin               text not null,           -- taxpayer GSTIN (15-char, format-checked)
  gst_username        text not null,           -- taxpayer's GST PORTAL username (header gst_username)
  state_cd            text not null,           -- first 2 digits of GSTIN (header state_cd)

  -- WhiteBooks transaction id from the auth chain (header txn). Rotates per
  -- OTP/auth cycle; kept for trace + as the idempotency key on re-OTP.
  txn                 text,

  -- ENCRYPTED tokens (AES-256-GCM, nonce||ct||tag). NEVER plaintext. NULL until
  -- authtoken is exchanged. Stored as bytea so the ciphertext is opaque to SQL.
  auth_token_enc      bytea,
  refresh_token_enc   bytea,

  -- Session timing (reference §3.5: 6h token, lean ~30-day re-OTP).
  token_expires_at    timestamptz,             -- now()+6h at issue; silent-refresh job gates on this
  session_started_at  timestamptz,             -- first authtoken of the current OTP cycle (keep-alive cap clock)
  last_refresh_at     timestamptz,             -- last successful refreshtoken call

  status              public.gst_session_status not null default 'pending_otp',

  -- Consent linkage: the specific append-only consents event (consent_gst_data)
  -- that authorised THIS taxpayer-data connection. ON DELETE SET NULL so purging
  -- old consent rows never cascade-deletes a live credential; withdrawal is
  -- handled by flipping status->'revoked', not by deleting this FK.
  consent_id          uuid references public.consents(id) on delete set null,

  -- Operational counters (re-OTP UX + abuse forensics).
  last_error          text,                    -- last GSP/auth error message (no secrets)
  refresh_failures    integer not null default 0,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  -- Same 15-char GSTIN guard as users.gstin / document_extractions convention.
  constraint gst_credentials_gstin_format_chk
    check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  constraint gst_credentials_state_cd_chk
    check (state_cd = left(gstin, 2)),
  -- One live credential row per (user, gstin). Re-OTP UPDATEs in place.
  unique (user_id, gstin)
);

comment on table  public.gst_credentials             is 'Per-user WhiteBooks GSP session. One row per (user,gstin); re-OTP updates in place. Service-role only.';
comment on column public.gst_credentials.auth_token_enc    is 'AES-256-GCM ciphertext (nonce||ct||tag) of the WhiteBooks auth token, encrypted app-side with GST_TOKEN_ENC_KEY. NEVER store plaintext; never log.';
comment on column public.gst_credentials.refresh_token_enc is 'AES-256-GCM ciphertext of the refresh token. Same key/encoding as auth_token_enc.';
comment on column public.gst_credentials.session_started_at is 'Start of the current OTP cycle; clock for the GSTN keep-alive hard cap (to verify in sandbox, reference §3.5).';
comment on column public.gst_credentials.consent_id         is 'FK to the consents event (consent_gst_data=true) that authorised this connection. ON DELETE SET NULL; withdrawal flips status to revoked.';


-- =====================================================================
-- 3. gstr2b_snapshots — one row per (user, gstin, rtnprd, chksum) pull of
--    GSTR-2B. Versioned across re-pulls: a new gendt/chksum => a new row;
--    an identical chksum re-pull is an idempotent no-op (ON CONFLICT).
-- =====================================================================
create table if not exists public.gstr2b_snapshots (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  gstin               text not null,
  rtnprd              text not null,           -- MMYYYY (reference §3.4)

  -- GSTN integrity / version fields straight off the 2B payload (reference §5).
  gendt               text,                    -- generation date as returned (e.g. '14-12-2024')
  chksum              text,                    -- payload checksum -> idempotency / change detection
  version             text,                    -- schema version
  file_count          smallint,                -- 'fc' — pages fetched via filenum pagination

  -- Raw payload (all pages merged) for replay / re-reconciliation without re-pull.
  raw_payload         jsonb not null default '{}'::jsonb,

  -- Parsed roll-up (cheap dashboard / Message-3 reads without scanning jsonb).
  total_docs          integer,
  total_taxable       numeric(15, 2),
  total_cgst          numeric(15, 2),
  total_sgst          numeric(15, 2),
  total_igst          numeric(15, 2),
  total_cess          numeric(15, 2),
  itc_available       numeric(15, 2),          -- itcsumm available total
  itc_unavailable     numeric(15, 2),          -- itcsumm unavailable total

  status              public.gstr2b_snapshot_status not null default 'pending',
  int_tran_id         text,                    -- gen2b/get2b internal txn id while generating
  api_error_code      text,                    -- RET2B1023 / RET2B1016 etc. (errors arrive inside HTTP 200)

  -- Versioning: exactly one CURRENT snapshot per (user,gstin,rtnprd). Newer
  -- gendt supersedes; reconciliation_results FK the snapshot they ran against.
  is_current          boolean not null default true,

  fetched_at          timestamptz,             -- when /gstr2b/all completed
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint gstr2b_rtnprd_format_chk check (rtnprd ~ '^[0-9]{6}$'),
  constraint gstr2b_gstin_format_chk
    check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')
);

-- Idempotent re-pull: identical (user,gstin,rtnprd,chksum) collapses to one row.
-- chksum is null only transiently (pending/generating) — coalesce so those
-- in-flight rows don't collide on a shared NULL.
create unique index if not exists gstr2b_snapshots_identity_uniq
  on public.gstr2b_snapshots (user_id, gstin, rtnprd, coalesce(chksum, ''));

-- At most one CURRENT snapshot per period (the one recon runs against).
create unique index if not exists gstr2b_snapshots_current_uniq
  on public.gstr2b_snapshots (user_id, gstin, rtnprd) where is_current;

comment on table  public.gstr2b_snapshots         is 'Versioned GSTR-2B pulls. New gendt/chksum => new row; identical chksum re-pull is a no-op. is_current marks the latest per (user,gstin,rtnprd).';
comment on column public.gstr2b_snapshots.chksum  is 'GSTN payload checksum; the change-detection / idempotency key across re-pulls.';
comment on column public.gstr2b_snapshots.raw_payload is 'Full merged 2B JSON (all filenum pages). Lets recon re-run without re-hitting the GSP.';


-- =====================================================================
-- 4. reconciliation_results — per-invoice match outcome for a given
--    2B snapshot run. Links a document_extractions row (books side) and/or
--    a 2B invoice reference, into a bucket with variance + ITC + deadline.
-- =====================================================================
create table if not exists public.reconciliation_results (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  -- Which 2B snapshot this verdict was computed against (re-recon => new rows).
  snapshot_id         uuid not null references public.gstr2b_snapshots(id) on delete cascade,

  -- Books side: the purchase-register row, if matched. NULL for a pure
  -- missing-in-books (2B-only) invoice. ON DELETE CASCADE: deleting the bill
  -- removes its recon verdict.
  document_extraction_id uuid references public.document_extractions(id) on delete cascade,

  -- 2B side reference (denormalised so missing-in-books rows have a key even
  -- with no books row). Mirrors the 2B docdata invoice identity (reference §5).
  twob_supplier_gstin text,                    -- ctin
  twob_invoice_number text,                    -- inum
  twob_invoice_date   date,                    -- dt
  twob_taxable_value  numeric(15, 2),          -- txval
  twob_total_tax      numeric(15, 2),          -- cgst+sgst+igst+cess
  twob_ims_status     text,                    -- imsStatus carried from 2B (e.g. 'A'/'R'/'P'/'NA')

  bucket              public.recon_bucket not null,
  match_score         numeric(4, 3),           -- 1.000 exact; <1 fuzzy confidence

  -- Variance detail (per-field deltas, tolerance hits, reasons) for the UI.
  --   { "taxable_delta": -1.50, "tax_delta": 0, "date_delta_days": 2,
  --     "gstin_match": true, "tolerances_applied": ["rounding","date"] }
  variance            jsonb not null default '{}'::jsonb,

  itc_eligibility     public.itc_eligibility,  -- eligible / ineligible / hold (reference §7-§8)

  -- Legal deadline tracking (reference §8). section_16_4_deadline is the
  -- 30-Nov-of-following-FY cut-off; at_risk flags credit in jeopardy
  -- (missing-in-2B near the cutoff, or 180-day Rule-37 reversal looming).
  section_16_4_deadline date,
  at_risk             boolean not null default false,
  at_risk_reason      text,                    -- e.g. 'vendor_not_filed', 'rule_37_180d', 'sec_16_4_near'

  -- Has this verdict already been surfaced to the user (Message 3 / assistant)?
  notified_at         timestamptz,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  -- A given books row gets ONE verdict per snapshot run.
  constraint recon_books_or_2b_present_chk
    check (document_extraction_id is not null or twob_invoice_number is not null)
);

-- One verdict per (snapshot, books-row). Partial: only when a books row exists.
create unique index if not exists recon_snapshot_doc_uniq
  on public.reconciliation_results (snapshot_id, document_extraction_id)
  where document_extraction_id is not null;

comment on table public.reconciliation_results is 'Per-invoice recon verdict for a 2B snapshot run. Links books (document_extractions) and/or a 2B invoice into a bucket with variance, ITC eligibility, and Section 16(4) deadline tracking.';


-- =====================================================================
-- 5. ims_actions — append-only audit of every Accept/Reject/Pending IMS
--    action taken (the wedge). One row per action attempt; the GSTN
--    checksum-action model means we record the checksum we acted on.
-- =====================================================================
create table if not exists public.ims_actions (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  gstin               text not null,
  rtnprd              text not null,           -- MMYYYY the action applies to

  -- The invoice this action targets. We keep both the 2B identity and a
  -- soft link to the recon verdict that prompted it (recon row may later be
  -- recomputed; ON DELETE SET NULL keeps the audit row intact).
  recon_result_id     uuid references public.reconciliation_results(id) on delete set null,
  supplier_gstin      text,                    -- ctin
  invoice_number      text,                    -- inum
  invoice_date        date,

  -- GSTN checksum-action model (reference §4.1): act by sending checksum+flag.
  checksum            text not null,
  action_flag         public.ims_action_flag not null,   -- A / R / P / D / no_action
  remarks             text,                    -- optional R/P remarks (surface to supplier)

  source              text not null default 'whatsapp',  -- where the action originated
  status              public.ims_action_status not null default 'pending',

  -- GSP round-trip provenance (no secrets in here).
  api_txn             text,                    -- GSP transaction id for this save
  api_response        jsonb,                   -- raw GSP response (success/error payload)
  error_message       text,

  acted_at            timestamptz not null default now(),  -- when the user chose the action
  confirmed_at        timestamptz,             -- when the GSP confirmed it landed
  created_at          timestamptz not null default now(),

  constraint ims_actions_rtnprd_format_chk check (rtnprd ~ '^[0-9]{6}$'),
  constraint ims_actions_source_chk check (source in ('whatsapp', 'dashboard', 'auto'))
);

comment on table  public.ims_actions          is 'APPEND-ONLY audit of IMS Accept/Reject/Pending actions. One row per attempt; records the GSTN checksum acted on. Never UPDATE except to land status/api_response on the same attempt row.';
comment on column public.ims_actions.checksum is 'GSTN per-invoice checksum from the get-call; the action is checksum+flag (reference §4.1).';


-- =====================================================================
-- 6. INDEXES (access-pattern driven)
-- =====================================================================

-- gst_credentials --------------------------------------------------------
-- Silent-refresh job: "which active sessions expire soon?" — drives the <6h
-- refresh timer (reference §3.5). Partial index keeps it tiny.
create index if not exists gst_credentials_refresh_due_idx
  on public.gst_credentials (token_expires_at)
  where status = 'active';
-- Re-OTP job: find sessions that fell out of 'active'.
create index if not exists gst_credentials_status_idx
  on public.gst_credentials (status);
create index if not exists gst_credentials_user_idx
  on public.gst_credentials (user_id);

-- gstr2b_snapshots -------------------------------------------------------
-- Dashboard / recon: latest snapshot for a (user, period). (Identity + current
-- uniques above already cover the hot equality lookups; this aids history scans.)
create index if not exists gstr2b_snapshots_user_period_idx
  on public.gstr2b_snapshots (user_id, gstin, rtnprd, fetched_at desc);
-- Generation-poller: rows still being generated (gen2b -> get2b loop).
create index if not exists gstr2b_snapshots_inflight_idx
  on public.gstr2b_snapshots (status) where status in ('pending', 'generating');

-- reconciliation_results -------------------------------------------------
-- Message-3 / dashboard: a user's verdicts by bucket.
create index if not exists recon_user_bucket_idx
  on public.reconciliation_results (user_id, bucket);
-- Deadline protection: the at-risk countdown queue (reference §8). Partial =>
-- only the rows the alerting job cares about.
create index if not exists recon_at_risk_idx
  on public.reconciliation_results (user_id, section_16_4_deadline)
  where at_risk;
-- Un-notified verdicts to push (Message 3).
create index if not exists recon_unnotified_idx
  on public.reconciliation_results (user_id) where notified_at is null;
-- Recompute / supersede by snapshot.
create index if not exists recon_snapshot_idx
  on public.reconciliation_results (snapshot_id);

-- ims_actions ------------------------------------------------------------
-- Audit + "what's the latest action on this invoice this period?"
create index if not exists ims_actions_user_period_idx
  on public.ims_actions (user_id, gstin, rtnprd, acted_at desc);
-- Retry/poller queue for actions not yet confirmed on the portal.
create index if not exists ims_actions_pending_idx
  on public.ims_actions (status) where status in ('pending', 'sent');


-- =====================================================================
-- 7. TRIGGERS (updated_at bumpers — reuse the shared fn).
--    ims_actions is append-only and has no updated_at, so no trigger.
-- =====================================================================
drop trigger if exists trg_gst_credentials_updated_at on public.gst_credentials;
create trigger trg_gst_credentials_updated_at
  before update on public.gst_credentials
  for each row execute function public.set_updated_at();

drop trigger if exists trg_gstr2b_snapshots_updated_at on public.gstr2b_snapshots;
create trigger trg_gstr2b_snapshots_updated_at
  before update on public.gstr2b_snapshots
  for each row execute function public.set_updated_at();

drop trigger if exists trg_recon_results_updated_at on public.reconciliation_results;
create trigger trg_recon_results_updated_at
  before update on public.reconciliation_results
  for each row execute function public.set_updated_at();


-- =====================================================================
-- 8. ROW LEVEL SECURITY (ENABLED + FORCED; deny-all to anon/authenticated).
--    service_role (lib/supabase/server.ts) bypasses RLS and retains access.
--    A defence-in-depth "user_own_*" policy mirrors document_extractions,
--    even though auth.uid() is null (Supabase Auth unused).
-- =====================================================================
alter table public.gst_credentials       enable row level security;
alter table public.gstr2b_snapshots       enable row level security;
alter table public.reconciliation_results enable row level security;
alter table public.ims_actions            enable row level security;

alter table public.gst_credentials        force row level security;
alter table public.gstr2b_snapshots        force row level security;
alter table public.reconciliation_results  force row level security;
alter table public.ims_actions             force row level security;

revoke all on public.gst_credentials        from anon, authenticated;
revoke all on public.gstr2b_snapshots        from anon, authenticated;
revoke all on public.reconciliation_results  from anon, authenticated;
revoke all on public.ims_actions             from anon, authenticated;

drop policy if exists "user_own_gst_credentials" on public.gst_credentials;
create policy "user_own_gst_credentials" on public.gst_credentials
  for all to authenticated
  using  ((select auth.uid()::text) = user_id::text)
  with check ((select auth.uid()::text) = user_id::text);

drop policy if exists "user_own_gstr2b_snapshots" on public.gstr2b_snapshots;
create policy "user_own_gstr2b_snapshots" on public.gstr2b_snapshots
  for all to authenticated
  using  ((select auth.uid()::text) = user_id::text)
  with check ((select auth.uid()::text) = user_id::text);

drop policy if exists "user_own_recon_results" on public.reconciliation_results;
create policy "user_own_recon_results" on public.reconciliation_results
  for all to authenticated
  using  ((select auth.uid()::text) = user_id::text)
  with check ((select auth.uid()::text) = user_id::text);

drop policy if exists "user_own_ims_actions" on public.ims_actions;
create policy "user_own_ims_actions" on public.ims_actions
  for all to authenticated
  using  ((select auth.uid()::text) = user_id::text)
  with check ((select auth.uid()::text) = user_id::text);
