-- =====================================================================
-- GST connector — IMS (Invoice Management System) store.
--
-- IMS is the GSTN inbox where every B2B invoice/note a supplier files in
-- GSTR-1/1A/IFF lands awaiting the RECIPIENT's action (Accept / Reject /
-- keep Pending) BEFORE GSTR-2B is drafted (~14th). No action by the cutoff =
-- DEEMED ACCEPTED. Reakon mirrors that inbox here so the taxpayer actions it
-- from the dashboard (and over WhatsApp) instead of the portal.
--
--   * ims_invoices   — the current inbox snapshot (one row per IMS doc) with
--                      the portal's current status. Upserted on each sync.
--   * ims_action_log — append-only audit of every Accept/Reject/Pending we
--                      committed to the portal (async /ims/save -> poll), incl.
--                      the redacted request + verbatim response for triage.
--
-- Mirrors the applied schema conventions EXACTLY (see gstr2b_snapshots):
--   * uuid PK default gen_random_uuid()
--   * timestamptz created_at/updated_at + shared public.set_updated_at() trigger
--   * RLS ENABLED + FORCED, deny-all to anon/authenticated; ALL access via the
--     service-role client (lib/supabase/server.ts)
--   * FK to public.users(id) ON DELETE CASCADE (DPDP erasure)
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- Portal-side status of an IMS invoice. 'no_action' is the GSTN default that
-- becomes deemed-accepted at 2B draft — the risk Reakon surfaces.
do $$ begin
  create type public.ims_portal_status as enum ('no_action', 'accepted', 'rejected', 'pending');
exception when duplicate_object then null; end $$;

-- Lifecycle of a committed action: queued (save accepted, int_tran_id issued)
-- -> confirmed (status poll succeeded) | failed (poll error/timeout/API error).
do $$ begin
  create type public.ims_action_result as enum ('queued', 'confirmed', 'failed');
exception when duplicate_object then null; end $$;

-- ── Inbox snapshot ───────────────────────────────────────────────────
create table if not exists public.ims_invoices (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.users(id) on delete cascade,

  gstin             text not null,            -- recipient's OWN GSTIN (the taxpayer)
  section           text not null,            -- b2b|b2ba|b2bcn|b2bcna|b2bdn|b2bdna|ecom|ecoma
  supplier_gstin    text,                     -- stin (supplier GSTIN)
  supplier_name     text,                     -- trade/legal name when surfaced

  doc_number        text not null,            -- inum or nt_num
  doc_date          text,                     -- idt or nt_dt, as returned (DD-MM-YYYY)
  doc_type          text,                     -- inv_typ / note type / section-implied
  source_form       text,                     -- srcform (R1, R1A, IFF, ...)
  source_rtnprd     text,                     -- rtnprd (supplier filing period, MMYYYY)
  pos               text,                     -- place of supply (state code)

  inv_value         numeric(15, 2),           -- val
  taxable           numeric(15, 2),           -- txval
  igst              numeric(15, 2),
  cgst              numeric(15, 2),
  sgst              numeric(15, 2),
  cess              numeric(15, 2),

  portal_status     public.ims_portal_status not null default 'no_action',
  ims_status_raw    text,                     -- raw status string off the payload, pre-normalization

  -- Verbatim invoice record. Echoed back (plus action/prev_status) on /ims/save,
  -- and kept so we can correct the extractors once production shapes are confirmed.
  raw               jsonb not null default '{}'::jsonb,

  fetched_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint ims_invoices_section_chk
    check (section in ('b2b','b2ba','b2bcn','b2bcna','b2bdn','b2bdna','ecom','ecoma')),
  constraint ims_invoices_gstin_format_chk
    check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')
);

-- Natural identity of an IMS doc — upsert target on re-sync.
create unique index if not exists ims_invoices_identity_uniq
  on public.ims_invoices (
    user_id, gstin, section,
    coalesce(supplier_gstin, ''), doc_number, coalesce(source_rtnprd, '')
  );

-- Dashboard: a user's inbox, filterable by current status.
create index if not exists ims_invoices_user_status_idx
  on public.ims_invoices (user_id, gstin, portal_status);

comment on table public.ims_invoices is
  'Mirror of the GSTN IMS inbox: one row per B2B invoice/note awaiting the recipient''s Accept/Reject/Pending. Upserted by identity on each sync; portal_status reflects the last known portal state. Service-role only.';

drop trigger if exists trg_ims_invoices_updated_at on public.ims_invoices;
create trigger trg_ims_invoices_updated_at
  before update on public.ims_invoices
  for each row execute function public.set_updated_at();

alter table public.ims_invoices enable row level security;
alter table public.ims_invoices force  row level security;
revoke all on public.ims_invoices from anon, authenticated;

-- ── Action audit log (append-only) ──────────────────────────────────
create table if not exists public.ims_action_log (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.users(id) on delete cascade,

  gstin             text not null,
  ret_period        text,                     -- filing period sent on /ims/save (MMYYYY)
  invoice_id        uuid references public.ims_invoices(id) on delete set null,
  section           text,
  doc_number        text,
  supplier_gstin    text,

  action            text not null,            -- 'A' (accept) | 'R' (reject) | 'P' (pending)
  prev_status       text,                     -- code sent as prev_status to GSTN
  int_tran_id       text,                     -- async handle returned by /ims/save

  result            public.ims_action_result not null default 'queued',
  error             text,
  raw_request       jsonb,                    -- REDACTED save payload (no creds/txn)
  raw_response      jsonb,                    -- verbatim save/status response

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint ims_action_log_action_chk check (action in ('A','R','P'))
);

create index if not exists ims_action_log_user_idx
  on public.ims_action_log (user_id, created_at desc);

create index if not exists ims_action_log_tran_idx
  on public.ims_action_log (int_tran_id);

comment on table public.ims_action_log is
  'Append-only audit of IMS Accept/Reject/Pending committed to the portal (async /ims/save -> /ims/status poll). raw_request is redacted; raw_response is verbatim for triage. Service-role only.';

drop trigger if exists trg_ims_action_log_updated_at on public.ims_action_log;
create trigger trg_ims_action_log_updated_at
  before update on public.ims_action_log
  for each row execute function public.set_updated_at();

alter table public.ims_action_log enable row level security;
alter table public.ims_action_log force  row level security;
revoke all on public.ims_action_log from anon, authenticated;
