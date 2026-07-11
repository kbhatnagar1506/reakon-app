-- =====================================================================
-- Notification outbox — event-driven WhatsApp, not fixed-time crons.
--
-- Any part of the infra ENQUEUES an event the moment something happens (2B
-- ready, new at-risk finding, vendor pre-deadline, IMS cutoff, deadline offset).
-- A 10-minute drain cron BUNDLES a user's pending events into ONE natural brief
-- and sends it inside the allowed IST windows (13:00–14:30, 18:00–18:30,
-- 19:00–20:45) — max 1 proactive bundle/day (2 when something urgent lands).
--
-- Idempotency chain: dedupe_key UNIQUE stops duplicate enqueues; the drain's
-- atomic claim (pending → bundled with a batch_id) stops double-bundling under
-- concurrent/overlapping drains; one send per claimed batch keeps Twilio clean.
-- Daily cap is DERIVED from sent rows (count distinct batch_id since IST day
-- start) — no counter table to drift.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf).
-- =====================================================================

do $$ begin
  create type public.notif_status as enum ('pending', 'bundled', 'sent', 'suppressed', 'failed');
exception when duplicate_object then null; end $$;

create table if not exists public.notification_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  kind        text not null,
    -- vendor_unfiled_predeadline | twob_ready | itc_landed | recon_risk_new |
    -- ims_deadline | deadline_generic | vendor_replied | internal_drift
  payload     jsonb not null default '{}',
  dedupe_key  text not null unique,
  priority    text not null default 'normal' check (priority in ('normal', 'urgent')),
  not_before  timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  status      public.notif_status not null default 'pending',
  attempts    integer not null default 0,
  batch_id    uuid,
  sent_at     timestamptz
);

-- The drain's hot path: due, still-pending events.
create index if not exists notif_events_pending_idx
  on public.notification_events (status, not_before)
  where status in ('pending', 'bundled');
-- Daily-cap + "what did you send me" reads.
create index if not exists notif_events_user_sent_idx
  on public.notification_events (user_id, sent_at desc);

alter table public.notification_events enable row level security;
alter table public.notification_events force  row level security;
-- No policies on purpose: service-role only.
