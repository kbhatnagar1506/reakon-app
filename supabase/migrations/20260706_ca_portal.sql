-- CA portal — CA profiles (referral codes) + CA↔client attribution links.
--
-- Model matches the rest of the app: service-role-only access with FORCE RLS acting
-- as a blanket deny for anon/authenticated (the server uses the service-role client;
-- see db-review.md). No policies are created → anon/authenticated get nothing;
-- service_role bypasses RLS.
--
-- Apply via the Supabase SQL Editor (Dashboard → SQL Editor → paste → Run) or the
-- Supabase MCP. Idempotent (IF NOT EXISTS) so it is safe to re-run.

-- 1) CA profile: one row per CA user, carrying their unique, shareable referral code.
create table if not exists public.ca_profiles (
  user_id       uuid primary key references public.users(id) on delete cascade,
  firm_name     text,
  referral_code text not null unique,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- 2) Attribution: which client (business owner) is served by which CA. This is also
--    the 20%-incentive attribution, so it must be exact. A client has AT MOST ONE
--    active CA link at a time (partial unique index below).
create table if not exists public.ca_client_links (
  id             uuid primary key default gen_random_uuid(),
  ca_user_id     uuid not null references public.users(id) on delete cascade,
  client_user_id uuid not null references public.users(id) on delete cascade,
  referral_code  text not null,
  incentive_pct  numeric not null default 20,   -- payout basis, snapshot at link time
  status         text not null default 'active' check (status in ('active','revoked')),
  linked_at      timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  revoked_at     timestamptz,
  -- A CA can't be their own client (attribution/payout would be nonsensical).
  constraint ca_client_links_not_self_chk check (ca_user_id <> client_user_id)
);

-- One ACTIVE CA per client (a client can re-link later; history stays as revoked rows).
create unique index if not exists ca_client_links_one_active_per_client
  on public.ca_client_links (client_user_id) where status = 'active';

-- Fast "all of a CA's active clients" lookup (the portfolio query).
create index if not exists ca_client_links_ca_active
  on public.ca_client_links (ca_user_id) where status = 'active';

-- RLS: enable + FORCE, no policies → deny-all for anon/authenticated; service_role bypasses.
alter table public.ca_profiles      enable row level security;
alter table public.ca_profiles      force  row level security;
alter table public.ca_client_links  enable row level security;
alter table public.ca_client_links  force  row level security;

-- Belt-and-suspenders: strip any default grants to the client-facing roles.
revoke all on public.ca_profiles     from anon, authenticated;
revoke all on public.ca_client_links from anon, authenticated;

-- ── atomic re-link ───────────────────────────────────────────────────────────
-- Attribution drives a 20% payout, so re-linking must be all-or-nothing. Doing the
-- revoke-old + insert-new as two separate statements from the app can, on a crash
-- between them, leave a client with NO active CA (payout silently lost). This
-- function does both in one transaction, and is idempotent: re-submitting the SAME
-- CA's code is a no-op that preserves the original linked_at (so tenure-based
-- incentive clocks don't reset). service_role-only (the app's service client calls
-- it); SECURITY INVOKER (no bypass needed — service_role already bypasses RLS).
create or replace function public.link_client_to_ca(
  p_client uuid, p_ca uuid, p_code text, p_incentive numeric default 20
) returns text
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  if p_client = p_ca then return 'self'; end if;
  if exists (select 1 from public.ca_client_links
             where client_user_id = p_client and ca_user_id = p_ca and status = 'active') then
    return 'unchanged';                       -- already linked to this CA → keep linked_at
  end if;
  update public.ca_client_links set status = 'revoked', revoked_at = now()
    where client_user_id = p_client and status = 'active';
  insert into public.ca_client_links (ca_user_id, client_user_id, referral_code, incentive_pct, status)
    values (p_ca, p_client, p_code, coalesce(p_incentive, 20), 'active');
  return 'linked';
end;
$$;
revoke all on function public.link_client_to_ca(uuid, uuid, text, numeric) from public, anon, authenticated;
grant  execute on function public.link_client_to_ca(uuid, uuid, text, numeric) to service_role;
