-- 180-day ITC reversal watch (Section 16(2), 2nd proviso).
-- Adds a nullable payment-date marker to purchase bills. When the owner marks a
-- bill paid to the supplier, its 180-day reversal clock stops. NULL = unpaid.
--
-- Backfilled as NULL for all existing rows (unpaid until the owner says otherwise).

alter table public.document_extractions
  add column if not exists paid_at timestamptz null;

-- Partial index: the reversal watch only ever scans unpaid, claimable purchases.
create index if not exists document_extractions_reversal_watch_idx
  on public.document_extractions (user_id, invoice_date)
  where paid_at is null and itc_scenario = 'claimable_pending_connector';

comment on column public.document_extractions.paid_at is
  'When the supplier was paid (owner-marked). NULL = unpaid; drives the 180-day ITC reversal watch.';
