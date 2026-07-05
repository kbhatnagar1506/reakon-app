-- =====================================================================
-- Item 1: FULL atomic RPCs for the 2B / reconcile / return-summary writers.
--
-- The app writers previously did multi-statement swaps (insert-then-delete for
-- reconcile; demote-then-insert for 2b/3b/1) with interim, code-only guards
-- (created_at run-boundary trick; chksum idempotency; 23505 self-heal). Those
-- guards kept the code SAFE — this is hardening, not a hole. These RPCs fold each
-- swap into ONE transaction so a mid-swap failure can never leave a duplicated /
-- currentless / emptied state, and the 2b upsert can finally target the
-- coalesce(chksum,'') EXPRESSION index that PostgREST on_conflict cannot.
--
-- Wired in lib/gst/reconcile.ts (reconcileForUser) and lib/gst/sync2b.ts
-- (persistSnapshot / persist3bSummary / persist1Summary). Service-role only.
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf).
-- =====================================================================

-- ── reconcile: atomic recompute swap (replace the whole per-user finding set) ──
create or replace function public.reconcile_replace_findings(
  p_user_id uuid,
  p_gstin   text,
  p_rows    jsonb
) returns integer
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_count integer;
begin
  delete from public.reconciliation_results where user_id = p_user_id;

  insert into public.reconciliation_results (
    user_id, gstin, bill_id, state, tier, match_source, matched_period, matched_ref,
    matched_supplier_gstin, matched_supplier_name, matched_inum, matched_date,
    matched_taxable, matched_tax, tax_amount, ai_verdict, ai_confidence, ai_reasoning, ai_model
  )
  select
    p_user_id, p_gstin,
    (r->>'bill_id')::uuid,
    (r->>'state')::public.recon_state,
    (r->>'tier')::public.recon_tier,
    r->>'match_source', r->>'matched_period', r->>'matched_ref',
    r->>'matched_supplier_gstin', r->>'matched_supplier_name', r->>'matched_inum', r->>'matched_date',
    (r->>'matched_taxable')::numeric, (r->>'matched_tax')::numeric, (r->>'tax_amount')::numeric,
    r->>'ai_verdict', r->>'ai_confidence', r->>'ai_reasoning', r->>'ai_model'
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) as r;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ── 2B: atomic demote + upsert (idempotent on chksum) ─────────────────────────
create or replace function public.persist_2b_snapshot(
  p_user_id uuid, p_gstin text, p_rtnprd text,
  p_chksum text, p_gendt text, p_raw jsonb, p_roll jsonb
) returns text   -- 'ready' | 'unchanged'
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_current_id uuid;
  v_current_chksum text;
begin
  select id, coalesce(chksum, '') into v_current_id, v_current_chksum
  from public.gstr2b_snapshots
  where user_id = p_user_id and gstin = p_gstin and rtnprd = p_rtnprd and is_current
  limit 1;

  if v_current_id is not null and v_current_chksum = coalesce(p_chksum, '') then
    update public.gstr2b_snapshots set fetched_at = now() where id = v_current_id;
    return 'unchanged';
  end if;

  if v_current_id is not null then
    update public.gstr2b_snapshots set is_current = false where id = v_current_id;
  end if;

  insert into public.gstr2b_snapshots (
    user_id, gstin, rtnprd, gendt, chksum, raw_payload,
    supplier_count, total_docs, total_taxable, total_cgst, total_sgst,
    total_igst, total_cess, itc_available, itc_unavailable, status, is_current, fetched_at
  ) values (
    p_user_id, p_gstin, p_rtnprd, p_gendt, p_chksum, coalesce(p_raw, '{}'::jsonb),
    (p_roll->>'supplierCount')::int, (p_roll->>'totalDocs')::int,
    (p_roll->>'totalTaxable')::numeric, (p_roll->>'totalCgst')::numeric, (p_roll->>'totalSgst')::numeric,
    (p_roll->>'totalIgst')::numeric, (p_roll->>'totalCess')::numeric,
    (p_roll->>'itcAvailable')::numeric, (p_roll->>'itcUnavailable')::numeric,
    'ready', true, now()
  )
  on conflict (user_id, gstin, rtnprd, coalesce(chksum, '')) do update set
    gendt = excluded.gendt, raw_payload = excluded.raw_payload,
    supplier_count = excluded.supplier_count, total_docs = excluded.total_docs,
    total_taxable = excluded.total_taxable, total_cgst = excluded.total_cgst,
    total_sgst = excluded.total_sgst, total_igst = excluded.total_igst,
    total_cess = excluded.total_cess, itc_available = excluded.itc_available,
    itc_unavailable = excluded.itc_unavailable,
    status = 'ready', is_current = true, fetched_at = now();

  return 'ready';
end;
$$;

-- ── 3B: atomic demote + insert (history-preserving) ───────────────────────────
create or replace function public.persist_3b_summary(
  p_user_id uuid, p_gstin text, p_retperiod text, p_derived jsonb, p_raw jsonb
) returns void
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  update public.gstr3b_summaries set is_current = false
  where user_id = p_user_id and gstin = p_gstin and retperiod = p_retperiod and is_current;

  insert into public.gstr3b_summaries (
    user_id, gstin, retperiod,
    claimed_igst, claimed_cgst, claimed_sgst, claimed_cess, claimed_total,
    outward_taxable, outward_tax, filed, raw_payload, is_current, fetched_at
  ) values (
    p_user_id, p_gstin, p_retperiod,
    (p_derived->>'claimed_igst')::numeric, (p_derived->>'claimed_cgst')::numeric,
    (p_derived->>'claimed_sgst')::numeric, (p_derived->>'claimed_cess')::numeric,
    (p_derived->>'claimed_total')::numeric,
    (p_derived->>'outward_taxable')::numeric, (p_derived->>'outward_tax')::numeric,
    coalesce((p_derived->>'filed')::boolean, true), coalesce(p_raw, '{}'::jsonb), true, now()
  );
end;
$$;

-- ── GSTR-1: atomic demote + insert (history-preserving, carries b2b_payload) ──
create or replace function public.persist_1_summary(
  p_user_id uuid, p_gstin text, p_retperiod text, p_derived jsonb, p_raw jsonb, p_b2b jsonb
) returns void
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  update public.gstr1_summaries set is_current = false
  where user_id = p_user_id and gstin = p_gstin and retperiod = p_retperiod and is_current;

  insert into public.gstr1_summaries (
    user_id, gstin, retperiod,
    outward_taxable, outward_igst, outward_cgst, outward_sgst, outward_cess, outward_tax,
    total_records, gross_turnover, filed, raw_payload, b2b_payload, is_current, fetched_at
  ) values (
    p_user_id, p_gstin, p_retperiod,
    (p_derived->>'outward_taxable')::numeric, (p_derived->>'outward_igst')::numeric,
    (p_derived->>'outward_cgst')::numeric, (p_derived->>'outward_sgst')::numeric,
    (p_derived->>'outward_cess')::numeric, (p_derived->>'outward_tax')::numeric,
    (p_derived->>'total_records')::int, (p_derived->>'gross_turnover')::numeric,
    coalesce((p_derived->>'filed')::boolean, true),
    coalesce(p_raw, '{}'::jsonb), p_b2b, true, now()
  );
end;
$$;

-- Service-role only. Supabase default privileges grant EXECUTE to PUBLIC *and*
-- directly to anon/authenticated on new functions, so revoke from all three.
revoke execute on function public.reconcile_replace_findings(uuid, text, jsonb)                    from public, anon, authenticated;
revoke execute on function public.persist_2b_snapshot(uuid, text, text, text, text, jsonb, jsonb)  from public, anon, authenticated;
revoke execute on function public.persist_3b_summary(uuid, text, text, jsonb, jsonb)               from public, anon, authenticated;
revoke execute on function public.persist_1_summary(uuid, text, text, jsonb, jsonb, jsonb)         from public, anon, authenticated;
grant  execute on function public.reconcile_replace_findings(uuid, text, jsonb)                    to service_role;
grant  execute on function public.persist_2b_snapshot(uuid, text, text, text, text, jsonb, jsonb)  to service_role;
grant  execute on function public.persist_3b_summary(uuid, text, text, jsonb, jsonb)               to service_role;
grant  execute on function public.persist_1_summary(uuid, text, text, jsonb, jsonb, jsonb)         to service_role;
