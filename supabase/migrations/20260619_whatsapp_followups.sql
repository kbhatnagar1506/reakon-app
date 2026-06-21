-- =====================================================================
-- WhatsApp follow-up engine + bulk batching support.
--
-- 1. pending_actions — a value-hook offer we sent the user that's awaiting a
--    reply ("Want the breakdown?" / "Is this a corrected version?"). The inbound
--    text handler reads the latest pending action, the LLM interprets the reply,
--    and the action executes. One-shot, short-lived.
-- 2. document_extractions.itc_* — persist the ITC verdict scenario so (a) batch
--    summaries and aggregate hooks (month ITC total, blocked total) don't have to
--    re-run the engine, and (b) the batch flush can find un-notified docs.
--
-- Mirrors schema.sql conventions: uuid PK, set_updated_at trigger, FK CASCADE,
-- re-runnable. pending_actions uses the deny-all RLS posture (enable + FORCE +
-- revoke, zero policies) like gst_credentials — service-role only.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- ── 1. pending_actions ───────────────────────────────────────────────
create table if not exists public.pending_actions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,

  -- itc_summary | blocked_total | vendor_total | duplicate_resolve | connect_gst
  action_type  text not null,
  document_id  uuid references public.documents(id) on delete cascade,
  payload      jsonb not null default '{}',

  status       text not null default 'pending'
               check (status in ('pending', 'done', 'cancelled', 'expired')),
  expires_at   timestamptz not null,

  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- RLS: enable + FORCE + zero policies => deny-all (service-role bypasses).
alter table public.pending_actions enable row level security;
alter table public.pending_actions force row level security;
revoke all on public.pending_actions from anon, authenticated;

-- Latest active offer per user (the reply handler reads exactly this).
create index if not exists idx_pending_actions_active
  on public.pending_actions (user_id, created_at desc) where status = 'pending';

drop trigger if exists trg_pending_actions_updated_at on public.pending_actions;
create trigger trg_pending_actions_updated_at
  before update on public.pending_actions
  for each row execute function public.set_updated_at();

-- ── 2. document_extractions ITC verdict + notification state ──────────
alter table public.document_extractions
  add column if not exists itc_scenario    text,        -- engine verdict: blocked | claimable_pending_connector | ...
  add column if not exists itc_notified     boolean not null default false,
  add column if not exists itc_notified_at  timestamptz,
  add column if not exists superseded_at    timestamptz; -- set when a later 'corrected version' replaces this row (or when this row is a confirmed mistaken dup)

-- Batch flush: find this user's processed-but-unsent verdicts.
create index if not exists idx_doc_extractions_unnotified
  on public.document_extractions (user_id, created_at)
  where itc_notified = false and status = 'done';

-- Aggregate hooks: month ITC / blocked totals grouped by verdict.
create index if not exists idx_doc_extractions_itc_scenario
  on public.document_extractions (user_id, itc_scenario)
  where status = 'done' and itc_scenario is not null;
