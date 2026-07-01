-- =====================================================================
-- B-side data backfills — cosmetic hardening, NOT blockers.
--
-- The code mitigations are already live (reads ignore both targets below), so
-- this only aligns the persisted data with what the read paths already compute.
-- Both statements are idempotent / re-runnable. Run the SELECTs first to see the
-- before-count, then the matching write.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- 1. document_extractions.deleted_at — sync from the parent document ----------
--
-- documents.deleted_at is the single source of truth for soft-delete; the
-- extraction's own deleted_at can diverge (the DELETE route now stamps both, but
-- 2 rows pre-date that). Reads already ignore them via `documents!inner` on
-- deleted_at (lib/gst/reconcile.ts, lib/itc/stats.ts, lib/assistant.ts), so this
-- is purely to align the mirror column for audits.

-- before: how many extractions are out of sync (expect 2)
-- select count(*) from public.document_extractions e
--   join public.documents d on d.id = e.document_id
--  where d.deleted_at is not null and e.deleted_at is null;

update public.document_extractions e
set deleted_at = d.deleted_at
from public.documents d
where e.document_id = d.id
  and d.deleted_at is not null
  and e.deleted_at is null;

-- 2. reconciliation_results — purge out-of-window seed rows (OPTIONAL) ---------
--
-- Findings whose portal match (matched_period) falls outside the rolling
-- 12-period window. This mirrors the read-time display filter EXACTLY
-- (lib/gst/reconcile.ts getReconciliation: keep iff matched_period is null OR in
-- windowPeriods()), so these rows are already hidden from the UI. They are also
-- wiped by the next reconcileForUser run, which does
-- `delete().eq("user_id", userId)` then reinserts only in-window findings — so a
-- stale duplicate row clears itself the same way. This DELETE is therefore
-- cosmetic; skip it entirely if you'd rather let the next reconcile run do it.
--
-- Window math matches lib/gst/window.ts windowPeriods(now, 12): newest =
-- previous completed month, oldest = 11 months before that, i.e. the in-window
-- range is [date_trunc('month', now()) - 12 months, date_trunc('month', now())).
-- Rows with NULL matched_period are bill-side findings — always kept.

-- before: how many rows would be purged (expect 31)
-- select count(*) from public.reconciliation_results
--  where matched_period is not null
--    and ( to_date(matched_period,'MMYYYY') <  date_trunc('month', now()) - interval '12 months'
--       or to_date(matched_period,'MMYYYY') >= date_trunc('month', now()) );

delete from public.reconciliation_results
where matched_period is not null
  and ( to_date(matched_period, 'MMYYYY') <  date_trunc('month', now()) - interval '12 months'
     or to_date(matched_period, 'MMYYYY') >= date_trunc('month', now()) );
