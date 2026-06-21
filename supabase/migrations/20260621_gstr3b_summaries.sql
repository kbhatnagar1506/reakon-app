-- =====================================================================
-- GST connector — GSTR-3B summaries (the "Claimed" side of ITC tracking).
--
-- One row per (user, gstin, retperiod) CURRENT pull of GSTR-3B Table-4 ITC,
-- so the credit-history view can show Claimable (from 2B) vs Claimed (from 3B)
-- per month without re-hitting the GSP. Versioned like gstr2b_snapshots: a new
-- chksum-less re-pull just refreshes is_current; history is kept.
--
-- Self-contained + re-runnable. Mirrors applied conventions (uuid PK,
-- set_updated_at trigger, RLS forced deny-all, FK users ON DELETE CASCADE).
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

create table if not exists public.gstr3b_summaries (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users(id) on delete cascade,

  gstin               text not null,
  retperiod           text not null,            -- MMYYYY

  -- ITC actually claimed — GSTR-3B Table 4 net ITC (itc_elg.itc_net).
  claimed_igst        numeric(15, 2),
  claimed_cgst        numeric(15, 2),
  claimed_sgst        numeric(15, 2),
  claimed_cess        numeric(15, 2),
  claimed_total       numeric(15, 2),

  -- Outward supply context (Table 3.1(a)) for the dashboard.
  outward_taxable     numeric(15, 2),
  outward_tax         numeric(15, 2),

  filed               boolean not null default true,  -- retsum returned data => filed
  raw_payload         jsonb not null default '{}'::jsonb,

  is_current          boolean not null default true,
  fetched_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint gstr3b_retperiod_format_chk check (retperiod ~ '^[0-9]{6}$'),
  constraint gstr3b_gstin_format_chk
    check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')
);

-- At most one CURRENT summary per period.
create unique index if not exists gstr3b_summaries_current_uniq
  on public.gstr3b_summaries (user_id, gstin, retperiod) where is_current;
create index if not exists gstr3b_summaries_user_idx
  on public.gstr3b_summaries (user_id, gstin, retperiod);

comment on table public.gstr3b_summaries is
  'GSTR-3B Table-4 ITC ("Claimed") per period, paired with gstr2b_snapshots ("Claimable") for the credit-history view. Service-role only.';

drop trigger if exists trg_gstr3b_summaries_updated_at on public.gstr3b_summaries;
create trigger trg_gstr3b_summaries_updated_at
  before update on public.gstr3b_summaries
  for each row execute function public.set_updated_at();

alter table public.gstr3b_summaries enable row level security;
alter table public.gstr3b_summaries force  row level security;
revoke all on public.gstr3b_summaries from anon, authenticated;
