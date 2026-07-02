-- =====================================================================
-- Standard low-risk hardening (from db-review.md advisor pass).
--   1. FORCE RLS on trusted_devices — the only table out of step with the
--      service-role-only deny-all posture every sibling table already has.
--      No app-behavior change (app connects via service-role, which bypasses
--      RLS either way); this only closes the gap for direct/admin postgres-user
--      access to the table.
--   2. Pin a stable search_path on 14 functions flagged mutable (lint 0011).
--      Pinned to `pg_catalog, public` so any unqualified table reference inside
--      these functions still resolves against public (no runtime breakage),
--      while removing the role-mutable search_path attack surface.
--
-- Verified post-apply: get_advisors(security) WARNs cleared; only the by-design
-- rls_enabled_no_policy INFO set remains (service-role-only design).
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand. Idempotent / re-runnable.
-- =====================================================================

alter table public.trusted_devices force row level security;

alter function public.set_updated_at()                 set search_path = pg_catalog, public;
alter function public.enforce_otp_send_throttle()      set search_path = pg_catalog, public;
alter function public.guard_document_delete()          set search_path = pg_catalog, public;
alter function public.touch_heartbeat(text, bigint)    set search_path = pg_catalog, public;
alter function public.purge_otp_challenges()           set search_path = pg_catalog, public;
alter function public.purge_otp_send_log()             set search_path = pg_catalog, public;
alter function public.purge_expired_sessions()         set search_path = pg_catalog, public;
alter function public.scrub_wa_raw_payload()           set search_path = pg_catalog, public;
alter function public.purge_old_wa_messages()          set search_path = pg_catalog, public;
alter function public.purge_old_ip_addresses()         set search_path = pg_catalog, public;
alter function public.backfill_document_retention()    set search_path = pg_catalog, public;
alter function public.request_document_erasure(uuid)   set search_path = pg_catalog, public;
alter function public.request_user_erasure(uuid)       set search_path = pg_catalog, public;
alter function public.bump_ingest_window(uuid, integer) set search_path = pg_catalog, public;
