-- =====================================================================
-- GST connector — GSTR-2A snapshots (LIVE, during-the-month inward view).
--
-- 2A is the DYNAMIC counterpart to 2B: it updates continuously as vendors file
-- their GSTR-1 through the month, whereas 2B is generated once (~14th) and is
-- then static. So 2B is refreshed monthly; 2A is refreshed DAILY into this table.
--
-- Unlike gstr2b_snapshots there's no chksum/version history — 2A is a live mirror,
-- so we keep exactly ONE current row per (user, gstin, retperiod) and overwrite it
-- on each daily sync (upsert).
--
-- Mirrors the applied schema conventions (see gstr2b_snapshots): uuid PK,
-- set_updated_at trigger, RLS enabled+forced deny-all, FK cascade.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

create table if not exists public.gstr2a_snapshots (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  gstin               text not null,
  retperiod           text not null,            -- MMYYYY (2A uses 'retperiod')

  -- Raw /gstr2a/b2b payload (verbatim) for the supplier drill-down + re-parse.
  raw_payload         jsonb not null default '{}'::jsonb,

  -- Parsed roll-up (cheap dashboard reads). b2b only (v1, same as 2B).
  supplier_count      integer,
  total_docs          integer,
  total_taxable       numeric(15, 2),
  total_cgst          numeric(15, 2),
  total_sgst          numeric(15, 2),
  total_igst          numeric(15, 2),
  total_cess          numeric(15, 2),
  total_tax           numeric(15, 2),

  fetched_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint gstr2a_retperiod_format_chk check (retperiod ~ '^[0-9]{6}$'),
  constraint gstr2a_gstin_format_chk
    check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')
);

-- One live row per period — upsert target on each daily sync.
create unique index if not exists gstr2a_snapshots_identity_uniq
  on public.gstr2a_snapshots (user_id, gstin, retperiod);

comment on table public.gstr2a_snapshots is
  'Live GSTR-2A mirror, refreshed daily (one row per user/gstin/retperiod, upserted). Dynamic inward view that updates as vendors file GSTR-1 through the month, ahead of the static monthly 2B. Service-role only.';

drop trigger if exists trg_gstr2a_snapshots_updated_at on public.gstr2a_snapshots;
create trigger trg_gstr2a_snapshots_updated_at
  before update on public.gstr2a_snapshots
  for each row execute function public.set_updated_at();

alter table public.gstr2a_snapshots enable row level security;
alter table public.gstr2a_snapshots force  row level security;
revoke all on public.gstr2a_snapshots from anon, authenticated;
