# Database Review — Supabase (project `bzfmiumwpuelozrlhsvf`)

_Snapshot generated 2026-07-03 via Supabase MCP. Row counts are planner estimates (`pg_stat_user_tables.n_live_tup`)._

Schema: `public` · 21 tables · 15 enum types · 20 recorded migrations.

---

## 1. Migration ledger (applied, in order)

| # | Version | Name |
|---|---------|------|
| 1 | 20260614213628 | reakon_unified_schema |
| 2 | 20260614215427 | 001_simplify_documents |
| 3 | 20260615203018 | widen_documents_mime_type_check |
| 4 | 20260616004330 | document_extractions |
| 5 | 20260616010912 | document_extractions |
| 6 | 20260617025400 | trusted_devices |
| 7 | 20260619003204 | whatsapp_followups_batching |
| 8 | 20260621034225 | gst_auth_ip |
| 9 | 20260621055718 | gstr2b_snapshots |
| 10 | 20260621064425 | gstr3b_summaries |
| 11 | 20260621194458 | extraction_softdelete_constraints |
| 12 | 20260621224153 | extraction_softdelete_constraints |
| 13 | 20260621224159 | gstr1_summaries |
| 14 | 20260621235645 | gstr1_b2b_payload |
| 15 | 20260622231350 | gst_ims |
| 16 | 20260622233334 | gst_ims_queued_actions |
| 17 | 20260623050637 | gstr2a_snapshots |
| 18 | 20260625051224 | reconciliation_results |
| 19 | 20260627115254 | vendor_contacts |
| 20 | 20260627115319 | gstr2a_snapshot_lifecycle |

**Applied since this ledger snapshot (post-`list_migrations` this session):**
- `vendor_contacts_reply_columns` — `last_reply`, `last_reply_at`, `reply_intent` on `vendor_contacts` ✅ (verified live)
- `bill_paid_at` — `paid_at` + partial reversal-watch index on `document_extractions` ✅ (verified live)

> Note: version/name pairs are the DB ledger; local filenames use a `YYYYMMDD_slug.sql` convention that doesn't always line up 1:1 with the recorded version. Data-only DML files (`20260627_b_side_data_backfill.sql`, `20260627_returns_history_prune.sql`) never appear here — they're backfills, not schema.

---

## 2. Tables — RLS posture & row estimates

Security model: **service-role only**. Every table has RLS `ENABLED`; almost all also `FORCE` it (owner can't bypass) and `REVOKE` from `anon`/`authenticated`. The app reaches the DB exclusively through the service client.

| Table | RLS | FORCE | Idx | ~Rows | Purpose |
|-------|:---:|:-----:|:---:|------:|---------|
| consents | ✅ | ✅ | 4 | 2 | Append-only DPDP consent event log |
| cron_heartbeat | ✅ | ✅ | 1 | 12 | pg_cron job liveness |
| document_extractions | ✅ | ✅ | 8 | 11 | Extracted invoice/bill data (has `user_own_extractions` policy) |
| documents | ✅ | ✅ | 8 | 17 | Uploaded/ingested source files |
| gst_credentials | ✅ | ✅ | 4 | 1 | Encrypted GSTN session creds |
| gstr1_summaries | ✅ | ✅ | 3 | 9 | GSTR-1 outward-supply summaries |
| gstr2a_snapshots | ✅ | ✅ | 3 | 4 | Live 2A mirror (daily upsert) |
| gstr2b_snapshots | ✅ | ✅ | 4 | 10 | Versioned 2B pulls |
| gstr3b_summaries | ✅ | ✅ | 3 | 9 | GSTR-3B Table-4 ITC claimed |
| ims_action_log | ✅ | ✅ | 3 | 0 | Append-only IMS Accept/Reject audit |
| ims_invoices | ✅ | ✅ | 4 | 21 | GSTN IMS inbox mirror |
| otp_challenges | ✅ | ✅ | 5 | 1 | WhatsApp OTP challenges (Argon2id) |
| otp_send_log | ✅ | ✅ | 3 | 3 | OTP send ledger (throttle-enforced) |
| reconciliation_results | ✅ | ✅ | 3 | 81 | Bill↔2B/2A reconciliation findings |
| sessions | ✅ | ✅ | 5 | 9 | Auth sessions (token hashes) |
| trusted_devices | ✅ | ✅ | 3 | 0 | Remembered devices |
| users | ✅ | ✅ | 7 | 2 | Accounts |
| vendor_contacts | ✅ | ✅ | 3 | 2 | Vendor contact registry + reply state |
| whatsapp_ingest_windows | ✅ | ✅ | 2 | 1 | Doc-batch ingest windows |
| whatsapp_messages | ✅ | ✅ | 8 | 157 | WhatsApp message log |
| whatsapp_pending_actions | ✅ | ✅ | 1 | 1 | Pending reply state (IMS/offers) |

✅ **`trusted_devices` now FORCEs RLS** (fixed 2026-07-03, migration `rls_and_function_search_path_hardening`) — it was previously the only table out of step; now aligned with every sibling.

---

## 3. Column inventory

### consents
`id uuid` · `user_id uuid` · `event consent_event` · `consent_terms bool` · `consent_gst_data bool` · `consent_whatsapp bool` · `consent_version text` · `notice_locale text` · `ip_address inet` · `user_agent text` · `consented_at timestamptz` · `created_at timestamptz`

### cron_heartbeat
`job_name text` · `last_run_at timestamptz` · `rows_affected bigint`

### document_extractions
`id uuid` · `document_id uuid` · `user_id uuid` · `status text` · `document_type text` · `direction text` · `vendor_name text` · `vendor_gstin text` · `vendor_address text` · `buyer_name text` · `buyer_gstin text` · `invoice_number text` · `invoice_date date` · `place_of_supply text` · `line_items jsonb` · `taxable_amount numeric` · `cgst_amount numeric` · `sgst_amount numeric` · `igst_amount numeric` · `cess_amount numeric` · `total_amount numeric` · `currency text` · `confidence numeric` · `needs_review bool` · `confirmed_at timestamptz` · `model text` · `raw_ocr jsonb` · `error_message text` · `created_at timestamptz` · `updated_at timestamptz` · `itc_scenario text` · `itc_blocked bool` · `itc_amount numeric` · `blocked_category text` · `flagged_for_review bool` · `deleted_at timestamptz` · `vendor_phone text` · `vendor_email text` · **`paid_at timestamptz`** _(new — 180-day watch)_

### documents
`id uuid` · `user_id uuid` · `message_id uuid` · `storage_bucket text` · `storage_path text` · `storage_deleted_at timestamptz` · `original_filename text` · `mime_type text` · `size_bytes bigint` · `sha256 char` · `source document_source` · `retain_until timestamptz` · `deleted_at timestamptz` · `created_at timestamptz` · `updated_at timestamptz`

### gst_credentials
`id uuid` · `user_id uuid` · `gstin text` · `state_cd text` · `gst_username_enc text` · `txn_enc text` · `sek_enc text` · `status gst_conn_status` · `token_expires_at timestamptz` · `session_started_at timestamptz` · `last_refresh_at timestamptz` · `refresh_lock_at timestamptz` · `refresh_failures int` · `pending_otp bool` · `otp_txn text` · `otp_requested_at timestamptz` · `consent_id uuid` · `last_error text` · `created_at timestamptz` · `updated_at timestamptz` · `auth_ip text`

### gstr1_summaries
`id uuid` · `user_id uuid` · `gstin text` · `retperiod text` · `outward_taxable numeric` · `outward_igst numeric` · `outward_cgst numeric` · `outward_sgst numeric` · `outward_cess numeric` · `outward_tax numeric` · `total_records int` · `gross_turnover numeric` · `filed bool` · `raw_payload jsonb` · `is_current bool` · `fetched_at timestamptz` · `created_at timestamptz` · `updated_at timestamptz` · `b2b_payload jsonb`

### gstr2a_snapshots
`id uuid` · `user_id uuid` · `gstin text` · `retperiod text` · `raw_payload jsonb` · `supplier_count int` · `total_docs int` · `total_taxable numeric` · `total_cgst numeric` · `total_sgst numeric` · `total_igst numeric` · `total_cess numeric` · `total_tax numeric` · `fetched_at timestamptz` · `created_at timestamptz` · `updated_at timestamptz` · `is_current bool` · `status text`

### gstr2b_snapshots
`id uuid` · `user_id uuid` · `gstin text` · `rtnprd text` · `gendt text` · `chksum text` · `version text` · `raw_payload jsonb` · `supplier_count int` · `total_docs int` · `total_taxable numeric` · `total_cgst numeric` · `total_sgst numeric` · `total_igst numeric` · `total_cess numeric` · `itc_available numeric` · `itc_unavailable numeric` · `status gstr2b_snapshot_status` · `api_error_code text` · `is_current bool` · `fetched_at timestamptz` · `created_at timestamptz` · `updated_at timestamptz`

### gstr3b_summaries
`id uuid` · `user_id uuid` · `gstin text` · `retperiod text` · `claimed_igst numeric` · `claimed_cgst numeric` · `claimed_sgst numeric` · `claimed_cess numeric` · `claimed_total numeric` · `outward_taxable numeric` · `outward_tax numeric` · `filed bool` · `raw_payload jsonb` · `is_current bool` · `fetched_at timestamptz` · `created_at timestamptz` · `updated_at timestamptz`

### ims_action_log
`id uuid` · `user_id uuid` · `gstin text` · `ret_period text` · `invoice_id uuid` · `section text` · `doc_number text` · `supplier_gstin text` · `action text` · `prev_status text` · `int_tran_id text` · `result ims_action_result` · `error text` · `raw_request jsonb` · `raw_response jsonb` · `created_at timestamptz` · `updated_at timestamptz`

### ims_invoices
`id uuid` · `user_id uuid` · `gstin text` · `section text` · `supplier_gstin text` · `supplier_name text` · `doc_number text` · `doc_date text` · `doc_type text` · `source_form text` · `source_rtnprd text` · `pos text` · `inv_value numeric` · `taxable numeric` · `igst numeric` · `cgst numeric` · `sgst numeric` · `cess numeric` · `portal_status ims_portal_status` · `ims_status_raw text` · `raw jsonb` · `fetched_at timestamptz` · `created_at timestamptz` · `updated_at timestamptz` · `desired_action text` · `desired_action_at timestamptz` · `push_state ims_push_state` · `pushed_at timestamptz` · `push_error text`

### otp_challenges
`id uuid` · `phone text` · `otp_hash text` · `purpose text` · `role user_role` · `attempts smallint` · `max_attempts smallint` · `expires_at timestamptz` · `consumed_at timestamptz` · `created_at timestamptz` · `ip_address inet` · `user_agent text`

### otp_send_log
`id uuid` · `phone text` · `purpose text` · `ip_address inet` · `user_agent text` · `twilio_sid text` · `created_at timestamptz`

### reconciliation_results
`id uuid` · `user_id uuid` · `gstin text` · `bill_id uuid` · `state recon_state` · `tier recon_tier` · `match_source text` · `matched_period text` · `matched_ref text` · `matched_supplier_gstin text` · `matched_supplier_name text` · `matched_inum text` · `matched_date text` · `matched_taxable numeric` · `matched_tax numeric` · `tax_amount numeric` · `deadline timestamptz` · `ai_verdict text` · `ai_confidence text` · `ai_reasoning text` · `ai_model text` · `created_at timestamptz` · `updated_at timestamptz`

### sessions
`id uuid` · `user_id uuid` · `token_hash text` · `auth_method auth_method` · `created_at timestamptz` · `last_used_at timestamptz` · `expires_at timestamptz` · `revoked_at timestamptz` · `ip_address inet` · `user_agent text`

### trusted_devices
`id uuid` · `user_id uuid` · `token_hash text` · `created_at timestamptz` · `expires_at timestamptz`

### users
`id uuid` · `email text` · `phone text` · `name text` · `password_hash text` · `role user_role` · `status user_status` · `email_verified bool` · `phone_verified bool` · `last_login_at timestamptz` · `created_at timestamptz` · `updated_at timestamptz` · `deleted_at timestamptz` · `gstin text` · `legal_name text` · `gst_username text` · `last_followup_at timestamptz` · `last_followup_type text`

### vendor_contacts
`id uuid` · `user_id uuid` · `vendor_gstin text` · `vendor_name text` · `phone text` · `email text` · `source text` · `opted_out bool` · `opted_out_at timestamptz` · `last_nudged_at timestamptz` · `nudge_count int` · `created_at timestamptz` · `updated_at timestamptz` · **`last_reply text`** · **`last_reply_at timestamptz`** · **`reply_intent text`** _(new — reply badge)_

### whatsapp_ingest_windows
`user_id uuid` · `window_started_at timestamptz` · `last_doc_at timestamptz` · `doc_count int` · `batch_notified bool` · `flushed bool`

### whatsapp_messages
`id uuid` · `direction wa_direction` · `user_id uuid` · `wa_phone text` · `twilio_sid text` · `conversation_sid text` · `conversation_key text` · `message_type wa_message_type` · `body text` · `template_sid text` · `template_variables jsonb` · `num_media smallint` · `status wa_status` · `error_code int` · `error_message text` · `queued_at timestamptz` · `sent_at timestamptz` · `delivered_at timestamptz` · `read_at timestamptz` · `received_at timestamptz` · `raw_payload jsonb` · `ip_address inet` · `created_at timestamptz` · `updated_at timestamptz`

### whatsapp_pending_actions
`user_id uuid` · `action_type text` · `document_id uuid` · `payload jsonb` · `created_at timestamptz` · `expires_at timestamptz`

---

## 4. Enum types

| Enum | Values |
|------|--------|
| auth_method | password, otp |
| consent_event | granted, withdrawn |
| document_source | whatsapp, upload |
| gst_conn_status | none, pending_otp, active, expired, revoked |
| gstr2b_snapshot_status | ready, no_data, error |
| ims_action_result | queued, confirmed, failed |
| ims_portal_status | no_action, accepted, rejected, pending |
| ims_push_state | none, pending, pushing, pushed, failed |
| recon_state | matched_exact, matched_fuzzy, matched_ai, value_mismatch, missing_in_2b, unbooked, duplicate, ims_rejected, needs_review |
| recon_tier | exact, fuzzy, ai, none |
| user_role | business_owner, ca |
| user_status | pending, active, suspended, deleted |
| wa_direction | inbound, outbound |
| wa_message_type | text, template, media, location, interactive |
| wa_status | queued, sent, delivered, read, failed, received |

---

## 5. Advisors

### Security

- **`rls_enabled_no_policy` (INFO × 20 tables)** — RLS is on but no policies exist. **Expected / by design**: this app is service-role-only with FORCE RLS acting as blanket deny-all for `anon`/`authenticated`. No action needed unless you intend to expose any table to client-side keys. (`document_extractions` is the exception — it carries a `user_own_extractions` policy.)
- ✅ **`function_search_path_mutable` — FIXED (2026-07-03)**. 14 functions (`set_updated_at`, `enforce_otp_send_throttle`, `guard_document_delete`, `touch_heartbeat`, `purge_otp_challenges`, `purge_otp_send_log`, `purge_expired_sessions`, `scrub_wa_raw_payload`, `purge_old_wa_messages`, `purge_old_ip_addresses`, `backfill_document_retention`, `request_document_erasure`, `request_user_erasure`, `bump_ingest_window`) pinned to `search_path = pg_catalog, public` via migration `rls_and_function_search_path_hardening`. Post-fix `get_advisors(security)` re-run confirms all WARN entries cleared; only the by-design `rls_enabled_no_policy` INFO set remains. [lint 0011](https://supabase.com/docs/guides/database/database-linter?lint=0011_function_search_path_mutable)

### Performance

- **`unindexed_foreign_keys` (INFO × 3)** — FKs without a covering index:
  - `gst_credentials.consent_id` → `gst_credentials_consent_id_fkey`
  - `ims_action_log.invoice_id` → `ims_action_log_invoice_id_fkey`
  - `whatsapp_pending_actions.document_id` → `whatsapp_pending_actions_document_id_fkey`
  Low urgency at current volumes; add covering indexes before these tables grow or if you delete parents often. [lint 0001](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys)
- **`auth_rls_initplan` (WARN × 1)** — `document_extractions.user_own_extractions` re-evaluates `auth.<fn>()`/`current_setting()` per row. Wrap in a scalar subquery (`(select auth.…())`) to evaluate once. Only matters at scale. [lint 0003](https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan)
- **`unused_index` (INFO × 23)** — many indexes never used yet (users_status/role/last_login/deleted, sessions_user, otp_expires/ip_created, consents_user/user_version, several whatsapp_messages, documents_message/created, gst_cred_pending_otp, doc_extractions_review/vendor_gstin, ims_action_log_tran, trusted_devices_user/token). **Expected on an early-stage DB with tiny row counts** — the planner just hasn't needed them. Don't prune yet; revisit once traffic is real.

---

## 6. Notes / follow-ups

1. ✅ **Done (2026-07-03)** — `trusted_devices` now FORCEs RLS.
2. ✅ **Done (2026-07-03)** — 14 functions pinned to a stable `search_path`; security advisor WARNs cleared.
3. ✅ **Done (2026-07-03)** — FK covering indexes added (`gst_credentials_consent_idx`, `ims_action_log_invoice_idx`, `whatsapp_pending_actions_document_idx`); `unindexed_foreign_keys` cleared.
4. ✅ **Done (2026-07-03)** — `document_extractions.user_own_extractions` policy rewritten to `(select auth.uid()) = user_id` (dropped redundant `::text` casts); `auth_rls_initplan` WARN cleared.
5. Everything else in the advisor output is expected for a low-volume, service-role-only design. Performance advisor now reports **only `unused_index` INFO** entries (including the 3 FK indexes just added — new, not yet exercised). Nothing to prune yet.
