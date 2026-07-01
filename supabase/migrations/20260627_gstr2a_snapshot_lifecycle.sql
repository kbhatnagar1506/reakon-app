-- =====================================================================
-- GSTR-2A snapshots — explicit lifecycle columns (is_current + status).
--
-- gstr2a_snapshots is a LIVE mirror: today exactly one row per
-- (user, gstin, retperiod), overwritten in place on each daily sync
-- (see lib/gst/sync2a.ts upsert2a). This adds two columns so the snapshot
-- has an explicit, queryable lifecycle instead of an implicit "the only row
-- is the live one":
--
--   * is_current — the live snapshot for its period. With the current
--     upsert-in-place writer there is exactly one row per period, so this is
--     always true. It is the seam for a future supersede-insert lifecycle that
--     RETAINS prior daily snapshots (flip the old row to is_current=false +
--     status='superseded', insert the new one) without changing reads.
--
--   * status — 'ready' (rolled-up b2b docs present) | 'no_data' (synced but the
--     period is empty) | 'superseded' (replaced by a newer snapshot of the same
--     period). Backfilled from total_docs on existing rows.
--
-- All statements are idempotent / re-runnable. Additive only: the existing
-- unconditional unique (gstr2a_snapshots_identity_uniq) is LEFT IN PLACE, so
-- the current upsert writer is unaffected. To later adopt supersede-insert,
-- DROP that index and rely on the partial unique below — that is a writer
-- change, deferred until lib/gst/sync2a.ts stops overwriting in place.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- 1. Columns (defaults backfill existing rows: all current, provisionally ready)
alter table public.gstr2a_snapshots
  add column if not exists is_current boolean not null default true,
  add column if not exists status     text    not null default 'ready';

-- 2. Status vocabulary guard (drop-then-add = re-runnable)
alter table public.gstr2a_snapshots
  drop constraint if exists gstr2a_status_chk;
alter table public.gstr2a_snapshots
  add constraint gstr2a_status_chk
  check (status in ('ready', 'no_data', 'superseded'));

-- 3. Backfill status from the rolled-up doc count (skip any already superseded).
--    Idempotent: re-running recomputes to the same value.
update public.gstr2a_snapshots
set status = case when coalesce(total_docs, 0) > 0 then 'ready' else 'no_data' end
where status <> 'superseded';

-- 4. One CURRENT snapshot per period — enforces the live-row invariant and is
--    the target the future supersede-insert writer will upsert against. Coexists
--    with gstr2a_snapshots_identity_uniq while there is one row per period.
create unique index if not exists gstr2a_snapshots_current_uniq
  on public.gstr2a_snapshots (user_id, gstin, retperiod) where is_current;

comment on column public.gstr2a_snapshots.is_current is
  'The live snapshot for this (user,gstin,retperiod). With the current upsert-in-place writer always true; the seam for a future supersede-insert lifecycle that retains prior daily snapshots.';
comment on column public.gstr2a_snapshots.status is
  'Snapshot lifecycle state: ready (rolled-up b2b docs present) | no_data (synced but empty) | superseded (replaced by a newer snapshot of the same period).';
