-- =====================================================================
-- V2 vendor recovery loop — foundation (Phase 0).
-- Registry of vendor contact details + opt-out/suppression + nudge state,
-- plus columns to capture contact straight off the invoice during extraction.
--
-- APPLY VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand. Idempotent / re-runnable.
-- After this lands, the extraction code (Gemini prompt + lib/extract.ts) can
-- start writing vendor_phone/vendor_email, and the loop can read vendor_contacts.
-- =====================================================================

-- One contact row per (user, vendor). Populated from invoice extraction + user input.
create table if not exists public.vendor_contacts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  vendor_gstin    text,
  vendor_name     text,
  phone           text,            -- E.164 when known (for WhatsApp/SMS)
  email           text,
  source          text,            -- 'invoice' | 'user' | 'gstn'
  opted_out       boolean not null default false,   -- STOP / suppression list
  opted_out_at    timestamptz,
  last_nudged_at  timestamptz,
  nudge_count     int not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index if not exists vendor_contacts_user_gstin_uniq
  on public.vendor_contacts (user_id, vendor_gstin) where vendor_gstin is not null;
create index if not exists vendor_contacts_user_idx on public.vendor_contacts (user_id);

-- keep updated_at fresh (shared fn from schema.sql, same as every sibling table)
drop trigger if exists trg_vendor_contacts_updated_at on public.vendor_contacts;
create trigger trg_vendor_contacts_updated_at
  before update on public.vendor_contacts
  for each row execute function public.set_updated_at();

-- Service-role only (the app reaches every GST table via the service client).
-- ENABLE + FORCE + revoke = the exact deny-all posture of gstr2a/2b/3b/1 and the
-- hardening the audit recommended for document_extractions (#11). FORCE matters:
-- without it the table owner bypasses RLS.
alter table public.vendor_contacts enable row level security;
alter table public.vendor_contacts force  row level security;
revoke all on public.vendor_contacts from anon, authenticated;

-- Capture vendor contact off the invoice during extraction (vendors usually print it).
alter table public.document_extractions
  add column if not exists vendor_phone text,
  add column if not exists vendor_email text;
