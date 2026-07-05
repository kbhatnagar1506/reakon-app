-- Item 2: revoke the leftover blanket GRANT to anon on document_extractions.
-- Every sibling GST table revokes anon/authenticated; document_extractions kept a
-- leftover `grant all` to anon from table creation. RLS (forced) already denies
-- anon (the user_own_extractions policy is scoped to `authenticated`), so this is
-- defense-in-depth cleanup, not a live hole. `authenticated` is LEFT INTACT — it
-- is the role the RLS policy targets for client-scoped access.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf).
revoke all on public.document_extractions from anon;
