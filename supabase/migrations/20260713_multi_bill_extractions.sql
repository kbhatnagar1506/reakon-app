-- ---------------------------------------------------------------------
-- Multi-bill support: one uploaded file (documents row) can contain MULTIPLE
-- distinct invoices (a batch scan / a multi-invoice PDF). document_extractions
-- moves from one-row-per-document to one-row-per-BILL, discriminated by
-- bill_index (0-based, in document order).
--
-- Backwards compatible by construction:
--   • every existing row gets bill_index = 0 (the default), so it stays valid;
--   • single-bill writers that don't set bill_index keep working (they write 0);
--   • reconciliation already iterates one bill per document_extractions row and
--     FKs to its `id` PK, so N rows per document = N reconciled bills with no
--     change to the reconcile engine.
--
-- Apply this BEFORE deploying the multi-bill application code — the code writes
-- bill_index, which must exist first. This migration alone is safe to run ahead
-- of the code (old code simply never sets the new column).
-- ---------------------------------------------------------------------

-- 1. The discriminator. NOT NULL DEFAULT 0 backfills every existing row to 0.
alter table public.document_extractions
  add column if not exists bill_index integer not null default 0;

-- 2. Replace UNIQUE(document_id) with UNIQUE(document_id, bill_index).
--    (The inline constraint from the create-table gets Postgres's default name.)
alter table public.document_extractions
  drop constraint if exists document_extractions_document_id_key;

alter table public.document_extractions
  add constraint document_extractions_document_id_bill_index_key
  unique (document_id, bill_index);

-- 3. Reads almost always fetch every bill for a document ordered by bill_index
--    (the polling endpoint, the documents list). Index the pair.
create index if not exists document_extractions_document_id_bill_index_idx
  on public.document_extractions (document_id, bill_index);
