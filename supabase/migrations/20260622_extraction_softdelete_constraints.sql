-- =====================================================================
-- document_extractions — soft-delete mirror + verdict integrity hardening.
--
-- Three changes, all on document_extractions, all idempotent / re-runnable:
--
--   1. deleted_at — mirrors documents.deleted_at. The DELETE route now stamps
--      both, so a user-deleted bill stops counting toward ITC aggregates
--      (lib/itc/stats.ts) and the WhatsApp Q&A (lib/assistant.ts). The row is
--      retained for audit, just filtered out of live reads.
--
--   2. FORCE ROW LEVEL SECURITY — every other GST table is ENABLE + FORCE +
--      deny-all (service-role only). document_extractions was ENABLE without
--      FORCE; this closes the inconsistency.
--
--   3. CHECK constraints on itc_scenario + blocked_category — the Documents UI
--      now lets users write these two columns directly (PATCH
--      /api/documents/[id]/extract). The sets below mirror the engine's
--      ItcScenario union (+ "superseded") and BLOCKED_CATEGORIES keys, acting
--      as a DB backstop behind the API allowlist. No existing row violates them.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
-- =====================================================================

-- 1. Soft-delete column ------------------------------------------------------
alter table public.document_extractions
  add column if not exists deleted_at timestamptz;

-- 2. Force RLS (was ENABLE without FORCE) ------------------------------------
alter table public.document_extractions force row level security;

-- 3. Verdict vocabulary constraints (drop-then-add = re-runnable) -------------
alter table public.document_extractions
  drop constraint if exists doc_ext_itc_scenario_chk;
alter table public.document_extractions
  add constraint doc_ext_itc_scenario_chk
  check (itc_scenario is null or itc_scenario in (
    'sales_receipt', 'composition', 'reverse_charge', 'blocked',
    'invalid_gstin', 'cancelled_gstin', 'claimable_pending_connector',
    'duplicate', 'superseded'
  ));

alter table public.document_extractions
  drop constraint if exists doc_ext_blocked_category_chk;
alter table public.document_extractions
  add constraint doc_ext_blocked_category_chk
  check (blocked_category is null or blocked_category in (
    'motor_vehicles', 'vessels_aircraft', 'vehicle_insurance_repair',
    'food_beverage', 'beauty_wellness', 'health_services',
    'club_fitness_membership', 'employee_insurance_ltc',
    'works_contract_immovable', 'construction_own_account',
    'personal_consumption', 'lost_stolen_gifts_samples',
    'composition_tax_paid', 'csr'
  ));
