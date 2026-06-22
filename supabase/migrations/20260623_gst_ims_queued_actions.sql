-- =====================================================================
-- GST IMS — queued-action columns (deferred push model).
--
-- Follow-up to 20260623_gst_ims.sql (already applied). Dashboard clicks no
-- longer push to the portal live; instead the user's choice is SAVED here
-- (push_state='pending') and the twice-daily `gst-ims` cron pushes it via
-- /ims/save, then flips push_state. portal_status stays the last CONFIRMED
-- portal state. Idempotent + re-runnable.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- Push lifecycle of a user's queued choice.
--   none    : no queued change
--   pending : user picked an action; awaiting the next cron push
--   pushing : a push is in flight (claimed by the cron)
--   pushed  : confirmed on the portal
--   failed  : portal rejected it (see push_error)
do $$ begin
  create type public.ims_push_state as enum ('none', 'pending', 'pushing', 'pushed', 'failed');
exception when duplicate_object then null; end $$;

alter table public.ims_invoices
  add column if not exists desired_action    text,            -- 'A' | 'R' | 'P' (null = no queued change)
  add column if not exists desired_action_at timestamptz,
  add column if not exists push_state        public.ims_push_state not null default 'none',
  add column if not exists pushed_at         timestamptz,
  add column if not exists push_error        text;

-- Guard the action code (drop-then-add so re-runs don't error on an existing constraint).
alter table public.ims_invoices drop constraint if exists ims_invoices_desired_action_chk;
alter table public.ims_invoices
  add constraint ims_invoices_desired_action_chk
  check (desired_action is null or desired_action in ('A','R','P'));

-- The cron's work queue: rows awaiting a push, per user.
create index if not exists ims_invoices_push_pending_idx
  on public.ims_invoices (user_id) where push_state = 'pending';

comment on column public.ims_invoices.desired_action is
  'The user''s queued Accept/Reject/Pending choice (A/R/P), saved on click and pushed to the portal by the twice-daily gst-ims cron. portal_status is the last confirmed portal state.';
