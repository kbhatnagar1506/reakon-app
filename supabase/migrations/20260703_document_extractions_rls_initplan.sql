-- Canonicalize the user_own_extractions RLS policy (lint 0003 auth_rls_initplan).
-- Was: (SELECT auth.uid())::text = user_id::text — already subselect-wrapped,
-- but the redundant ::text casts (auth.uid() and user_id are both uuid) tripped
-- the init-plan linter. Rewrite to the textbook uuid=uuid subselect form so
-- auth.uid() is evaluated once per query instead of per row.
--
-- Semantically identical: equality of two non-null uuids. Service-role still
-- bypasses RLS; this only affects the `authenticated` role path.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
alter policy user_own_extractions on public.document_extractions
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
