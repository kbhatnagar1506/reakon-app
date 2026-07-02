-- Covering indexes for the 3 FKs flagged by lint 0001 (unindexed_foreign_keys).
-- Speeds up FK lookups and parent-row deletes/cascade checks. Idempotent.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf),
-- NOT by hand.
create index if not exists gst_credentials_consent_idx
  on public.gst_credentials (consent_id);

create index if not exists ims_action_log_invoice_idx
  on public.ims_action_log (invoice_id);

create index if not exists whatsapp_pending_actions_document_idx
  on public.whatsapp_pending_actions (document_id);
