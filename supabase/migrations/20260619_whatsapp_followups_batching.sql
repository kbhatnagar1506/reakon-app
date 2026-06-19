-- =====================================================================
-- WhatsApp follow-up engine + bulk batching support.
--
-- Three concerns:
--   1. Persist the ITC verdict on each extraction (so follow-up aggregates +
--      the dashboard read it cheaply instead of recomputing from line items).
--   2. whatsapp_pending_actions — the one in-flight offer per user, so a reply
--      ("yes, show me") can be executed instead of falling into the Q&A bot.
--   3. whatsapp_ingest_windows + bump_ingest_window() — debounce/burst detection
--      so a 250-invoice dump becomes ONE summary, not 250 notifications.
--
-- Mirrors supabase/schema.sql conventions: uuid/text PK, shared
-- public.set_updated_at() trigger, RLS ENABLED + FORCED + zero policies =>
-- deny-all (service-role bypasses), FK to users ON DELETE CASCADE, re-runnable.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- ── 1. Persisted ITC verdict on document_extractions ────────────────────
-- Written by lib/extract.ts saveItcVerdict() right after classifyItc().
alter table public.document_extractions
  add column if not exists itc_scenario       text,
  add column if not exists itc_blocked        boolean not null default false,
  add column if not exists itc_amount         numeric,           -- GST in play (claimable or blocked)
  add column if not exists blocked_category   text,
  add column if not exists flagged_for_review boolean not null default false;

-- Dashboard "needs attention" queue + cheap exception filters for batch summaries.
create index if not exists idx_doc_extractions_flagged
  on public.document_extractions (user_id) where flagged_for_review = true;
create index if not exists idx_doc_extractions_user_created
  on public.document_extractions (user_id, created_at);

-- ── 2. Per-user follow-up cadence markers ───────────────────────────────
-- Drive "don't repeat the same hook" + "don't pester" rules in lib/itc/followups.ts.
alter table public.users
  add column if not exists last_followup_at   timestamptz,
  add column if not exists last_followup_type text;

-- ── 3. The single in-flight offer per user ──────────────────────────────
create table if not exists public.whatsapp_pending_actions (
  user_id     uuid primary key references public.users(id) on delete cascade,
  action_type text not null,                       -- itc_snapshot | blocked_tally | vendor_total | confirm_duplicate | connect_gst
  document_id uuid references public.documents(id) on delete cascade,
  payload     jsonb,                               -- e.g. { "vendor": "Sharma Traders", "supersedes": "<doc-uuid>" }
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null                 -- ~30 min; a stale offer is ignored
);

alter table public.whatsapp_pending_actions enable row level security;
alter table public.whatsapp_pending_actions force row level security;
revoke all on public.whatsapp_pending_actions from anon, authenticated;

-- ── 4. Ingest window for burst detection / debounced batch flush ────────
create table if not exists public.whatsapp_ingest_windows (
  user_id           uuid primary key references public.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  last_doc_at       timestamptz not null default now(),
  doc_count         int not null default 0,
  batch_notified    boolean not null default false, -- did we send the "batch incoming" notice?
  flushed           boolean not null default false  -- has the summary been sent / window closed?
);

alter table public.whatsapp_ingest_windows enable row level security;
alter table public.whatsapp_ingest_windows force row level security;
revoke all on public.whatsapp_ingest_windows from anon, authenticated;

-- Flush sweep: find windows idle long enough to summarise.
create index if not exists idx_wa_ingest_flush
  on public.whatsapp_ingest_windows (last_doc_at) where flushed = false;

-- Atomic "a document just arrived" — extend the active window or start a fresh
-- one. Returns the running doc_count and whether this opened a new window (so the
-- webhook can gate the instant ack). Concurrency-safe: the UPDATE row-locks the
-- active window so a burst of parallel webhooks serialises into a correct count.
create or replace function public.bump_ingest_window(p_user_id uuid, p_window_secs int default 60)
returns table (doc_count int, is_new boolean)
language plpgsql
security invoker
as $$
declare
  v_now   timestamptz := now();
  v_count int;
begin
  update public.whatsapp_ingest_windows w
     set doc_count   = w.doc_count + 1,
         last_doc_at = v_now
   where w.user_id = p_user_id
     and w.flushed = false
     and w.last_doc_at > v_now - make_interval(secs => p_window_secs)
  returning w.doc_count into v_count;

  if found then
    bump_ingest_window.doc_count := v_count;
    bump_ingest_window.is_new := false;
    return next;
    return;
  end if;

  insert into public.whatsapp_ingest_windows
    (user_id, window_started_at, last_doc_at, doc_count, batch_notified, flushed)
  values (p_user_id, v_now, v_now, 1, false, false)
  on conflict (user_id) do update
    set window_started_at = v_now,
        last_doc_at       = v_now,
        doc_count         = 1,
        batch_notified    = false,
        flushed           = false
  returning whatsapp_ingest_windows.doc_count into v_count;

  bump_ingest_window.doc_count := v_count;
  bump_ingest_window.is_new := true;
  return next;
end;
$$;

-- Only the service-role client should ever call this.
revoke all on function public.bump_ingest_window(uuid, int) from public;
grant execute on function public.bump_ingest_window(uuid, int) to service_role;
