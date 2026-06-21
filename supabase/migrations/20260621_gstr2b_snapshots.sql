-- =====================================================================
-- GST connector — GSTR-2B snapshots (12-month inward-supply store).
--
-- One row per (user, gstin, rtnprd) CURRENT pull of GSTR-2B, plus versioned
-- history across re-pulls (a new chksum => a new row; identical chksum re-pull
-- is an idempotent no-op). Backs the dashboard's 12-month ITC overview without
-- re-hitting the GSP or re-running classification on every page load.
--
-- Self-contained + re-runnable: the earlier all-in-one 20260619_gst_connector.sql
-- (which also defined this table) was superseded by the leaner
-- 20260619_gst_credentials.sql and never applied — so this migration stands alone
-- and does NOT touch gst_credentials.
--
-- Mirrors the applied schema conventions EXACTLY:
--   * uuid PK default gen_random_uuid()
--   * timestamptz created_at/updated_at + shared public.set_updated_at() trigger
--   * RLS ENABLED + FORCED, deny-all to anon/authenticated; ALL access via the
--     service-role client (lib/supabase/server.ts)
--   * FK to public.users(id) ON DELETE CASCADE (DPDP erasure)
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- GSTR-2B snapshot fetch lifecycle.
--   ready    : /gstr2b/all fetched + persisted
--   no_data  : period filed nothing / RET2B1016
--   error    : non-retryable API/parse failure (kept for trace)
do $$ begin
  create type public.gstr2b_snapshot_status as enum ('ready', 'no_data', 'error');
exception when duplicate_object then null; end $$;

create table if not exists public.gstr2b_snapshots (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  gstin               text not null,
  rtnprd              text not null,            -- MMYYYY

  -- GSTN integrity / version fields straight off the 2B payload.
  gendt               text,                     -- generation date as returned (e.g. '14-02-2026')
  chksum              text,                     -- payload checksum -> idempotency / change detection
  version             text,                     -- schema version

  -- Raw payload (verbatim) for replay / re-classification without re-pull.
  raw_payload         jsonb not null default '{}'::jsonb,

  -- Parsed roll-up (cheap dashboard reads without scanning jsonb). b2b only (v1).
  supplier_count      integer,
  total_docs          integer,
  total_taxable       numeric(15, 2),
  total_cgst          numeric(15, 2),
  total_sgst          numeric(15, 2),
  total_igst          numeric(15, 2),
  total_cess          numeric(15, 2),
  itc_available       numeric(15, 2),           -- sum of tax on invoices flagged itcavl = 'Y'
  itc_unavailable     numeric(15, 2),           -- sum of tax on invoices flagged itcavl != 'Y'

  status              public.gstr2b_snapshot_status not null default 'ready',
  api_error_code      text,                     -- RET2B1016 etc. (errors arrive inside HTTP 200)

  -- Versioning: exactly one CURRENT snapshot per (user,gstin,rtnprd).
  is_current          boolean not null default true,

  fetched_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint gstr2b_rtnprd_format_chk check (rtnprd ~ '^[0-9]{6}$'),
  constraint gstr2b_gstin_format_chk
    check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')
);

-- Idempotent re-pull: identical (user,gstin,rtnprd,chksum) collapses to one row.
create unique index if not exists gstr2b_snapshots_identity_uniq
  on public.gstr2b_snapshots (user_id, gstin, rtnprd, coalesce(chksum, ''));

-- At most one CURRENT snapshot per period.
create unique index if not exists gstr2b_snapshots_current_uniq
  on public.gstr2b_snapshots (user_id, gstin, rtnprd) where is_current;

-- Dashboard: a user's current snapshots, newest period first.
create index if not exists gstr2b_snapshots_user_current_idx
  on public.gstr2b_snapshots (user_id, gstin, rtnprd) where is_current;

comment on table  public.gstr2b_snapshots is
  'Versioned GSTR-2B pulls backing the 12-month ITC overview. New chksum => new row; identical chksum re-pull is a no-op. is_current marks the latest per (user,gstin,rtnprd). Service-role only.';

-- updated_at bumper (shared fn already exists from earlier migrations).
drop trigger if exists trg_gstr2b_snapshots_updated_at on public.gstr2b_snapshots;
create trigger trg_gstr2b_snapshots_updated_at
  before update on public.gstr2b_snapshots
  for each row execute function public.set_updated_at();

-- RLS: enabled + forced, deny-all to anon/authenticated (service-role bypasses).
alter table public.gstr2b_snapshots enable row level security;
alter table public.gstr2b_snapshots force  row level security;
revoke all on public.gstr2b_snapshots from anon, authenticated;
