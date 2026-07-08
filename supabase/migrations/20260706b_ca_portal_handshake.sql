-- ─────────────────────────────────────────────────────────────────────────────
-- CA PORTAL — link APPROVAL HANDSHAKE.
--
-- Problem (found in the ca-portal review): entering a CA's referral code used to
-- create an ACTIVE link immediately, which in one unconfirmed submission granted
-- the CA read access to the client's GST data AND set the 20% payout attribution —
-- with no CA-side confirmation. A leaked/guessed code could hijack attribution.
--
-- Fix: a client's link request now starts 'pending'. The CA must APPROVE it in
-- their console before it becomes 'active' (only active links appear in the
-- portfolio / count for payout). Supersedes link_client_to_ca with request/approve.
-- ─────────────────────────────────────────────────────────────────────────────

-- Allow the new 'pending' state. The original migration created the status check as
-- an inline column constraint, which Postgres auto-named ca_client_links_status_check
-- (not ..._chk), so drop BOTH names to be safe — otherwise the old check survives and
-- keeps rejecting 'pending'.
alter table public.ca_client_links drop constraint if exists ca_client_links_status_chk;
alter table public.ca_client_links drop constraint if exists ca_client_links_status_check;
alter table public.ca_client_links add constraint ca_client_links_status_chk
  check (status in ('pending', 'active', 'revoked'));

-- One pending request per (client, CA) pair — no duplicate-request spam.
create unique index if not exists ca_client_links_one_pending_per_pair
  on public.ca_client_links (client_user_id, ca_user_id) where status = 'pending';

-- ── request (owner) — create/keep a PENDING link; never touches an existing active
--    link, so requesting a new CA can't drop your current one until it's approved. ─
create or replace function public.request_ca_link(
  p_client uuid, p_ca uuid, p_code text, p_incentive numeric default 20
) returns text
language plpgsql set search_path to 'pg_catalog', 'public'
as $$
begin
  if p_client = p_ca then return 'self'; end if;
  if exists (select 1 from public.ca_client_links
             where client_user_id = p_client and ca_user_id = p_ca and status = 'active') then
    return 'already_active';
  end if;
  if exists (select 1 from public.ca_client_links
             where client_user_id = p_client and ca_user_id = p_ca and status = 'pending') then
    return 'already_pending';
  end if;
  insert into public.ca_client_links (ca_user_id, client_user_id, referral_code, incentive_pct, status)
    values (p_ca, p_client, p_code, coalesce(p_incentive, 20), 'pending');
  return 'pending';
end;
$$;

-- ── approve (CA) — atomically revoke the client's current active CA and activate
--    this pending link. Only the owning CA (p_ca) can approve their own request. ──
create or replace function public.approve_ca_link(p_link uuid, p_ca uuid)
returns text
language plpgsql set search_path to 'pg_catalog', 'public'
as $$
declare v_client uuid;
begin
  select client_user_id into v_client from public.ca_client_links
    where id = p_link and ca_user_id = p_ca and status = 'pending';
  if v_client is null then return 'not_found'; end if;   -- not this CA's, or not pending
  update public.ca_client_links set status = 'revoked', revoked_at = now()
    where client_user_id = v_client and status = 'active';
  update public.ca_client_links set status = 'active', linked_at = now() where id = p_link;
  return 'active';
end;
$$;

-- ── reject (CA) — decline a pending request. ─────────────────────────────────
create or replace function public.reject_ca_link(p_link uuid, p_ca uuid)
returns text
language plpgsql set search_path to 'pg_catalog', 'public'
as $$
begin
  update public.ca_client_links set status = 'revoked', revoked_at = now()
    where id = p_link and ca_user_id = p_ca and status = 'pending';
  if not found then return 'not_found'; end if;
  return 'rejected';
end;
$$;

-- The old immediate-active RPC is superseded.
drop function if exists public.link_client_to_ca(uuid, uuid, text, numeric);

revoke all on function public.request_ca_link(uuid, uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.approve_ca_link(uuid, uuid)                from public, anon, authenticated;
revoke all on function public.reject_ca_link(uuid, uuid)                 from public, anon, authenticated;
grant  execute on function public.request_ca_link(uuid, uuid, text, numeric) to service_role;
grant  execute on function public.approve_ca_link(uuid, uuid)                to service_role;
grant  execute on function public.reject_ca_link(uuid, uuid)                 to service_role;
