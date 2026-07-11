-- =====================================================================
-- Reconciliation RUN HISTORY — stop destroying the previous finding set.
--
-- Before this migration every reconcile run hard-DELETEd the user's whole
-- reconciliation_results set (reconcile_replace_findings), so "what changed
-- since yesterday / why was this at-risk last week" was unanswerable. Now each
-- run is a row in reconciliation_runs; findings carry (run_id, is_current) and
-- are SUPERSEDED, never deleted, with retention keeping the newest 30 runs per
-- user (max 90 days). The dashboard reads is_current=true; history reads by run.
--
-- DEPLOY ORDER (must hold): apply this migration FIRST, then deploy the code
-- that calls reconcile_record_run + filters is_current. Old code keeps working
-- against the migrated schema (is_current defaults true; the old RPC stays in
-- place until the new code is live — drop it in a later cleanup migration).
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf).
-- =====================================================================

-- ── 1. The runs table ──────────────────────────────────────────────────────────
create table if not exists public.reconciliation_runs (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.users(id) on delete cascade,
  gstin          text not null,
  trigger        text not null default 'unknown',   -- 'new bill' | '2A update' | '2B update' | 'manual' | 'agent' | 'cron' | 'upload' | 'backfill'
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  bills_in       integer,
  candidates_in  integer,
  ai_calls       integer,
  counts         jsonb                               -- {"matched_exact": 9, "missing_in_2b": 2, ...}
);

create index if not exists recon_runs_user_started_idx
  on public.reconciliation_runs (user_id, started_at desc);

alter table public.reconciliation_runs enable row level security;
alter table public.reconciliation_runs force  row level security;
-- No policies on purpose: service-role only (bypasses RLS); anon/authenticated get nothing.

-- ── 2. Run columns on the findings ─────────────────────────────────────────────
alter table public.reconciliation_results
  add column if not exists run_id     uuid references public.reconciliation_runs(id) on delete cascade,
  add column if not exists is_current boolean not null default true;

-- The dashboard's hot path: current findings per user.
create index if not exists recon_results_user_current_idx
  on public.reconciliation_results (user_id) where is_current;
create index if not exists recon_results_run_idx
  on public.reconciliation_results (run_id);
-- Per-bill timeline reads (state transitions across runs).
create index if not exists recon_results_bill_hist_idx
  on public.reconciliation_results (bill_id, created_at);

-- ── 3. Backfill: adopt today's rows into one synthetic run per user ───────────
do $$
declare
  u record;
  v_run uuid;
begin
  for u in
    select user_id, min(gstin) as gstin, min(created_at) as started, max(updated_at) as finished
    from public.reconciliation_results
    where run_id is null
    group by user_id
  loop
    insert into public.reconciliation_runs (user_id, gstin, trigger, started_at, finished_at, counts)
    values (
      u.user_id, coalesce(u.gstin, ''), 'backfill', coalesce(u.started, now()), coalesce(u.finished, now()),
      (select jsonb_object_agg(state, cnt) from (
         select state::text as state, count(*) as cnt
         from public.reconciliation_results
         where user_id = u.user_id and run_id is null
         group by state
       ) s)
    )
    returning id into v_run;

    update public.reconciliation_results
    set run_id = v_run, is_current = true
    where user_id = u.user_id and run_id is null;
  end loop;
end $$;

-- ── 4. The new writer RPC: supersede + insert + retention, one transaction ────
-- CONCURRENCY NOTE (multi-dyno): the app-side inflightReconciles mutex is
-- per-process only. If two dynos ever run this concurrently for one user, the
-- transactions serialize on the UPDATE's row locks — the loser's supersede runs
-- after the winner's insert commits, so the WORST case is two adjacent runs
-- (the earlier one instantly superseded), never duplicated is_current rows and
-- never a currentless state. That property is why supersede+insert lives in ONE
-- transaction here instead of two app calls.
create or replace function public.reconcile_record_run(
  p_user_id uuid,
  p_gstin   text,
  p_trigger text,
  p_meta    jsonb,       -- {"bills_in": n, "candidates_in": n, "ai_calls": n, "started_at": iso?}
  p_rows    jsonb
) returns uuid
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_run uuid;
begin
  insert into public.reconciliation_runs (user_id, gstin, trigger, started_at, bills_in, candidates_in, ai_calls)
  values (
    p_user_id, p_gstin, coalesce(nullif(p_trigger, ''), 'unknown'),
    coalesce((p_meta->>'started_at')::timestamptz, now()),
    (p_meta->>'bills_in')::int, (p_meta->>'candidates_in')::int, (p_meta->>'ai_calls')::int
  )
  returning id into v_run;

  -- Supersede, never delete: the previous set becomes history.
  update public.reconciliation_results
  set is_current = false
  where user_id = p_user_id and is_current;

  insert into public.reconciliation_results (
    user_id, gstin, bill_id, state, tier, match_source, matched_period, matched_ref,
    matched_supplier_gstin, matched_supplier_name, matched_inum, matched_date,
    matched_taxable, matched_tax, tax_amount, ai_verdict, ai_confidence, ai_reasoning, ai_model,
    run_id, is_current
  )
  select
    p_user_id, p_gstin,
    (r->>'bill_id')::uuid,
    (r->>'state')::public.recon_state,
    (r->>'tier')::public.recon_tier,
    r->>'match_source', r->>'matched_period', r->>'matched_ref',
    r->>'matched_supplier_gstin', r->>'matched_supplier_name', r->>'matched_inum', r->>'matched_date',
    (r->>'matched_taxable')::numeric, (r->>'matched_tax')::numeric, (r->>'tax_amount')::numeric,
    r->>'ai_verdict', r->>'ai_confidence', r->>'ai_reasoning', r->>'ai_model',
    v_run, true
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) as r;

  -- Per-state counts from what was ACTUALLY inserted (always consistent).
  update public.reconciliation_runs
  set finished_at = now(),
      counts = coalesce((
        select jsonb_object_agg(state, cnt) from (
          select state::text as state, count(*) as cnt
          from public.reconciliation_results
          where run_id = v_run
          group by state
        ) s
      ), '{}'::jsonb)
  where id = v_run;

  -- Retention: newest 30 runs per user AND nothing older than 90 days — but never
  -- the run just written (it's the newest, so both predicates exclude it).
  -- Findings cascade via the run_id FK.
  delete from public.reconciliation_runs
  where user_id = p_user_id
    and id in (
      select id from public.reconciliation_runs
      where user_id = p_user_id
      order by started_at desc
      offset 30
    );
  delete from public.reconciliation_runs
  where user_id = p_user_id
    and id <> v_run
    and started_at < now() - interval '90 days';

  return v_run;
end;
$$;

-- Service-role only (Supabase default privileges grant EXECUTE to PUBLIC + anon +
-- authenticated on new functions — revoke all three, mirror the 20260704 pattern).
revoke execute on function public.reconcile_record_run(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
grant  execute on function public.reconcile_record_run(uuid, text, text, jsonb, jsonb) to service_role;
