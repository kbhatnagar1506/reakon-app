-- Migration 001: Simplify documents table
-- Remove premature GST extraction fields — these will be added later
-- once the GST portal integration is scoped properly.

alter table public.documents
  drop column if exists seller_gstin,
  drop column if exists buyer_gstin,
  drop column if exists invoice_number,
  drop column if exists invoice_date,
  drop column if exists taxable_value,
  drop column if exists igst,
  drop column if exists cgst,
  drop column if exists sgst,
  drop column if exists total,
  drop column if exists itc_eligible,
  drop column if exists extraction_status,
  drop column if exists extracted_json;

-- Drop indexes that referenced removed columns
drop index if exists public.documents_status_idx;
drop index if exists public.documents_seller_gstin_idx;
drop index if exists public.documents_extracted_gin;

-- Drop extraction_status enum (no longer used)
drop type if exists public.extraction_status;
