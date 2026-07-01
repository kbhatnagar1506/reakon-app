-- =====================================================================
-- V2 vendor recovery loop — capture the latest vendor reply for the dashboard.
--
-- Vendor reply persistence is wired in app code (last_reply, last_reply_at,
-- reply_intent saved on each inbound vendor reply). These columns let the
-- dashboard render the reply as a badge without a re-fetch.
--   last_reply    : raw text of the most recent inbound vendor reply.
--   last_reply_at : when it arrived.
--   reply_intent  : classified intent (e.g. 'will_file' | 'disputes' | 'stop' | 'other').
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand. Idempotent / re-runnable.
-- =====================================================================

alter table public.vendor_contacts
  add column if not exists last_reply    text,
  add column if not exists last_reply_at timestamptz,
  add column if not exists reply_intent  text;
