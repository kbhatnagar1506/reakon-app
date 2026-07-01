-- =====================================================================
-- GSTR-3B / GSTR-1 summaries — one-time history prune.
--
-- gstr3b_summaries (~81 rows) and gstr1_summaries (~63 rows) for a single account
-- accumulated duplicate version rows: before the idempotency guard landed in
-- lib/gst/sync2b.ts (persist3bSummary / persist1Summary now skip the demote+insert
-- when the derived columns are unchanged), every return-sync run demoted the
-- current row and inserted a byte-identical new one. Reads only ever look at
-- is_current = true, so the demoted rows are dead weight.
--
-- The app-side guard (deployed main, NOT touched here) stops further growth, so a
-- flat delete of every non-current row is safe and will not regrow. The one
-- current row per (user, gstin, retperiod) is preserved by the WHERE clause.
-- Idempotent / re-runnable: a second run deletes nothing.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- before: rows to be pruned vs kept (expect ~ kept = one per filed period)
-- select 'gstr3b' as tbl,
--        count(*) filter (where not is_current) as to_prune,
--        count(*) filter (where is_current)     as keep
--   from public.gstr3b_summaries
-- union all
-- select 'gstr1',
--        count(*) filter (where not is_current),
--        count(*) filter (where is_current)
--   from public.gstr1_summaries;

delete from public.gstr3b_summaries where is_current = false;

delete from public.gstr1_summaries  where is_current = false;
