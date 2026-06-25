-- =====================================================================
-- GST reconciliation — bill ↔ GSTR-2B/2A match results.
--
-- One row per reconciliation FINDING:
--   * bill-side  : a purchase bill (document_extractions) matched (or not) to a
--                  2B/2A invoice. bill_id set.
--   * 2B-side    : a 2B/2A invoice we hold NO bill for ("unbooked"). bill_id null.
--
-- The matched counterpart is SNAPSHOTTED onto the row (matched_*) so the side-by-
-- side "the fields line up" UI renders with no re-fetch. The match is produced by
-- a cascade: exact → fuzzy → AI (Gemini) → needs_review. confidence/reasoning are
-- INTERNAL (logs/audit), never shown as a score.
--
-- Recompute model: cleared + reinserted per reconcile run (it's a derived view).
--
-- Mirrors applied conventions (uuid PK, set_updated_at, RLS forced deny-all,
-- FK cascade). APPLIED VIA the terminal Claude's Supabase MCP (project
-- bzfmiumwpuelozrlhsvf), NOT by hand.
-- =====================================================================

-- Terminal state of a reconciled item.
do $$ begin
  create type public.recon_state as enum (
    'matched_exact',   -- GSTIN + inum + date + taxable all align
    'matched_fuzzy',   -- aligned after normalization / within tolerance
    'matched_ai',      -- Gemini judged it the same invoice (auto, confident)
    'value_mismatch',  -- same invoice, but taxable/tax differs beyond rounding
    'missing_in_2b',   -- bill held, NOT in 2B/2A → vendor likely hasn't filed (AT RISK)
    'unbooked',        -- 2B/2A invoice with no bill on file → forward the bill
    'duplicate',       -- same bill captured twice
    'ims_rejected',    -- excluded from 2B because rejected/pending in IMS
    'needs_review'     -- genuinely ambiguous (AI unsure) → a human glance
  );
exception when duplicate_object then null; end $$;

-- Which tier resolved it (telemetry + UI "AI-matched" hinting).
do $$ begin
  create type public.recon_tier as enum ('exact', 'fuzzy', 'ai', 'none');
exception when duplicate_object then null; end $$;

create table if not exists public.reconciliation_results (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references public.users(id) on delete cascade,
  gstin                 text not null,

  -- Bill side (null for "unbooked" 2B-side findings).
  bill_id               uuid references public.document_extractions(id) on delete cascade,

  state                 public.recon_state not null,
  tier                  public.recon_tier not null default 'none',

  -- Matched 2B/2A counterpart, snapshotted for the side-by-side view.
  match_source          text,                  -- '2b' | '2a' | null
  matched_period        text,                  -- MMYYYY
  matched_ref           text,                  -- identity key: ctin|inum|period
  matched_supplier_gstin text,
  matched_supplier_name text,
  matched_inum          text,
  matched_date          text,                  -- as returned (DD-MM-YYYY)
  matched_taxable       numeric(15, 2),
  matched_tax           numeric(15, 2),

  -- The ITC at stake on this finding + its time limit.
  tax_amount            numeric(15, 2),
  deadline              timestamptz,

  -- AI tier — INTERNAL only (never surfaced as a number).
  ai_verdict            text,                  -- matched | no_match | unsure
  ai_confidence         text,                  -- high | medium | low
  ai_reasoning          text,
  ai_model              text,

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint reconciliation_gstin_format_chk
    check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')
);

create index if not exists reconciliation_user_state_idx
  on public.reconciliation_results (user_id, gstin, state);
create index if not exists reconciliation_bill_idx
  on public.reconciliation_results (bill_id);

comment on table public.reconciliation_results is
  'Bill↔2B/2A reconciliation findings (cascade: exact→fuzzy→AI→review). Snapshots the matched counterpart for side-by-side UI. Recomputed per run. Service-role only.';

drop trigger if exists trg_reconciliation_results_updated_at on public.reconciliation_results;
create trigger trg_reconciliation_results_updated_at
  before update on public.reconciliation_results
  for each row execute function public.set_updated_at();

alter table public.reconciliation_results enable row level security;
alter table public.reconciliation_results force  row level security;
revoke all on public.reconciliation_results from anon, authenticated;
