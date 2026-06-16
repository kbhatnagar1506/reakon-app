-- GST ITC extraction pipeline: single-call Gemini vision OCR + classification.
-- Stores structured fields extracted from each WhatsApp document so we can
-- reconcile Input Tax Credit against GSTR-2B.

-- ---------------------------------------------------------------------
-- 1. users.gstin — the account holder's own GSTIN.
--    Direction (purchase vs sales) is derived deterministically by matching
--    this against the supplier/buyer GSTIN on each document, so the user
--    never has to classify documents by hand.
-- ---------------------------------------------------------------------
alter table public.users
  add column if not exists gstin text,
  add column if not exists legal_name text;

-- 15-char GSTIN format guard (NN AAAAA NNNN A NZ N). Nullable: collected post-signup.
alter table public.users
  drop constraint if exists users_gstin_format_chk;
alter table public.users
  add constraint users_gstin_format_chk
  check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$');

-- ---------------------------------------------------------------------
-- 2. document_extractions — one row per document (Gemini output + derived fields)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS document_extractions (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id       uuid        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id           uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- Pipeline status
  status            text        NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'processing', 'done', 'failed')),

  -- Document classification (base type from the document itself)
  document_type     text        CHECK (document_type IN (
                                  'tax_invoice', 'bill_of_supply',
                                  'credit_note', 'debit_note',
                                  'receipt', 'utility_bill', 'other'
                                )),

  -- Direction relative to the account holder, derived from GSTIN match:
  --   buyer_gstin  == user.gstin  -> 'purchase' (this is the ITC we protect)
  --   vendor_gstin == user.gstin  -> 'sales'    (output / self-issued)
  --   neither matches / no gstin  -> 'unknown'  (ask the user to confirm)
  direction         text        NOT NULL DEFAULT 'unknown'
                                CHECK (direction IN ('purchase', 'sales', 'unknown')),

  -- Vendor / supplier
  vendor_name       text,
  vendor_gstin      text,
  vendor_address    text,

  -- Buyer / recipient
  buyer_name        text,
  buyer_gstin       text,

  -- Invoice details
  invoice_number    text,
  invoice_date      date,
  place_of_supply   text,

  -- Line items: [{ description, hsn_sac, quantity, unit_price, taxable_value, gst_rate }]
  line_items        jsonb       NOT NULL DEFAULT '[]',

  -- Tax amounts
  taxable_amount    numeric(15, 2),
  cgst_amount       numeric(15, 2),
  sgst_amount       numeric(15, 2),
  igst_amount       numeric(15, 2),
  cess_amount       numeric(15, 2),
  total_amount      numeric(15, 2),
  currency          text        NOT NULL DEFAULT 'INR',

  -- Model self-reported confidence (0..1); low confidence -> needs_review
  confidence        numeric(4, 3),
  needs_review      boolean     NOT NULL DEFAULT false,

  -- Human-in-the-loop confirmation (via WhatsApp reply)
  confirmed_at      timestamptz,

  -- Provenance / debugging
  model             text,
  raw_ocr           jsonb,
  error_message     text,

  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  UNIQUE (document_id)
);

-- RLS: this app accesses the table only via the service-role client (which
-- bypasses RLS). Enable RLS anyway so the table is never reachable through the
-- anon/authenticated Data API. (auth.uid() is null here — Supabase Auth is unused —
-- so the policy is defence-in-depth, not the primary control.)
ALTER TABLE document_extractions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_own_extractions" ON document_extractions;
CREATE POLICY "user_own_extractions" ON document_extractions
  FOR ALL TO authenticated
  USING  ((SELECT auth.uid()::text) = user_id::text)
  WITH CHECK ((SELECT auth.uid()::text) = user_id::text);

CREATE INDEX IF NOT EXISTS idx_doc_extractions_user_status
  ON document_extractions (user_id, status);

CREATE INDEX IF NOT EXISTS idx_doc_extractions_review
  ON document_extractions (user_id) WHERE needs_review = true;

CREATE INDEX IF NOT EXISTS idx_doc_extractions_vendor_gstin
  ON document_extractions (vendor_gstin) WHERE vendor_gstin IS NOT NULL;

-- keep updated_at fresh (reuses the shared trigger fn from schema.sql)
DROP TRIGGER IF EXISTS trg_doc_extractions_updated_at ON document_extractions;
CREATE TRIGGER trg_doc_extractions_updated_at
  BEFORE UPDATE ON document_extractions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
