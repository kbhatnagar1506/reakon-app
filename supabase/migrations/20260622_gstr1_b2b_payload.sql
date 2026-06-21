-- =====================================================================
-- gstr1_summaries.b2b_payload — invoice-level GSTR-1 B2B sales.
--
-- The 12-month sync stores the GSTR-1 *summary* (sec_sum totals) in raw_payload.
-- To power the "latest month → show every invoice" drill-down on the My GST page
-- we also stash the per-invoice B2B sales list (the /gstr1/b2b response) here, the
-- sales-side mirror of gstr2b_snapshots.raw_payload's docdata.b2b purchase invoices.
--
-- Populated only when the summary shows B2B entries (saves a GSP call on
-- nil/unfiled periods). Nullable; flattened in lib/gst/returns.ts.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

alter table public.gstr1_summaries
  add column if not exists b2b_payload jsonb;
