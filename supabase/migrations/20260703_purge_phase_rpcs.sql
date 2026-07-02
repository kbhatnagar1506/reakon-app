-- =====================================================================
-- DPDP erasure — PURGE phase RPCs (called by app/api/cron/purge-data).
--
-- These are the hard-delete counterparts to the REQUEST-phase soft-delete
-- functions (request_user_erasure / request_document_erasure). The cron already
-- calls these two names; they were missing (PGRST202), silently breaking the
-- purge until the 2026-07-03 audit surfaced it. Created (not swapped) because
-- request_*_erasure have request-phase semantics — request_document_erasure only
-- soft-deletes one doc by id, and request_user_erasure re-anchors retain_until
-- +7y, which would BLOCK purge. Semantics verified via the Supabase MCP.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand. Idempotent (create or replace).
-- =====================================================================

-- Step 2: hard-delete document rows whose Storage object is confirmed gone.
-- guard_document_delete() permits DELETE exactly when storage_deleted_at is set,
-- so this WHERE clause deletes only rows the guard already allows. Cascades to
-- document_extractions / whatsapp_pending_actions. Returns the row count.
create or replace function public.purge_confirmed_deleted_documents()
returns integer
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_count integer;
begin
  with purged as (
    delete from public.documents
     where storage_deleted_at is not null
    returning 1
  )
  select count(*) into v_count from purged;
  return v_count;
end;
$$;

-- Step 3: hard-delete a soft-deleted user once no retained docs remain (the cron
-- pre-checks that). The FK cascade removes sessions, consents, whatsapp_messages,
-- document_extractions, documents, and every other user-scoped table. If any
-- remaining documents row is not yet storage-clean, guard_document_delete() will
-- raise and abort — the correct, fail-loud behaviour (never delete a row before
-- its Storage object is gone).
create or replace function public.hard_delete_user(p_user_id uuid)
returns void
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  delete from public.users where id = p_user_id;
end;
$$;

-- Destructive maintenance RPCs — service-role only. Functions grant EXECUTE to
-- PUBLIC by default, so revoke from PUBLIC (not just anon/authenticated, which
-- would leave the inherited PUBLIC grant) and re-grant to service_role.
revoke execute on function public.purge_confirmed_deleted_documents() from public;
revoke execute on function public.hard_delete_user(uuid)                from public;
grant  execute on function public.purge_confirmed_deleted_documents() to service_role;
grant  execute on function public.hard_delete_user(uuid)                to service_role;
