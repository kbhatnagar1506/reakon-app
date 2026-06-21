-- =====================================================================
-- GST connector — GSTR-1 summaries (the user's own OUTWARD/sales return).
--
-- Completes the 12-month return triplet alongside gstr2b_snapshots (inward /
-- "Claimable") and gstr3b_summaries (claimed ITC + outward as paid). This store
-- holds outward supply totals as REPORTED in GSTR-1, so the dashboard can
-- reconcile GSTR-1 (what you declared you sold) against GSTR-3B Table-3.1
-- (what you paid tax on) — a common mismatch that triggers GSTN notices.
--
-- One CURRENT row per (user, gstin, retperiod). Versioned like the others: a
-- re-pull demotes the old current row and inserts a fresh one; history is kept.
-- raw_payload always stored so the rollup can be refined against live data.
--
-- Self-contained + re-runnable. Mirrors applied conventions (uuid PK,
-- set_updated_at trigger, RLS forced deny-all, FK users ON DELETE CASCADE).
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

create table if not exists public.gstr1_summaries (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  gstin               text not null,
  retperiod           text not null,            -- MMYYYY

  -- Outward supply totals as reported in GSTR-1 (summed from the return summary).
  outward_taxable     numeric(15, 2),
  outward_igst        numeric(15, 2),
  outward_cgst        numeric(15, 2),
  outward_sgst        numeric(15, 2),
  outward_cess        numeric(15, 2),
  outward_tax         numeric(15, 2),           -- igst + cgst + sgst + cess
  total_records       integer,                  -- count of entries across sections
  gross_turnover      numeric(15, 2),           -- GSTR-1 'gt' (declared aggregate t/o), when present

  filed               boolean not null default true,  -- retsum returned data => filed
  raw_payload         jsonb not null default '{}'::jsonb,

  is_current          boolean not null default true,
  fetched_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint gstr1_retperiod_format_chk check (retperiod ~ '^[0-9]{6}$'),
  constraint gstr1_gstin_format_chk
    check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')
);

-- At most one CURRENT summary per period.
create unique index if not exists gstr1_summaries_current_uniq
  on public.gstr1_summaries (user_id, gstin, retperiod) where is_current;
create index if not exists gstr1_summaries_user_idx
  on public.gstr1_summaries (user_id, gstin, retperiod);

comment on table public.gstr1_summaries is
  'GSTR-1 outward-supply summary per period (the user''s own sales return), paired with gstr3b_summaries for GSTR-1-vs-3B outward reconciliation. Service-role only.';

drop trigger if exists trg_gstr1_summaries_updated_at on public.gstr1_summaries;
create trigger trg_gstr1_summaries_updated_at
  before update on public.gstr1_summaries
  for each row execute function public.set_updated_at();

alter table public.gstr1_summaries enable row level security;
alter table public.gstr1_summaries force  row level security;
revoke all on public.gstr1_summaries from anon, authenticated;
