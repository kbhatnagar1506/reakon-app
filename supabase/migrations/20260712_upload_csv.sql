-- =====================================================================
-- Universal uploader: accept text/csv documents.
--
-- CSV/Excel bulk import registers ONE documents row per imported invoice row
-- (document_extractions has UNIQUE(document_id), so a 200-row file cannot hang
-- 200 extractions off one document). Row-docs carry mime_type 'text/csv' with
-- storage_path '<parent path>#row-N' (unique per documents_bucket_path_uniq;
-- the physical bytes live once at the parent's path). The parent file row is a
-- normal saveDocument registration.
--
-- APPLIED VIA the terminal Claude's Supabase MCP (project bzfmiumwpuelozrlhsvf).
-- =====================================================================

ALTER TABLE public.documents
  DROP CONSTRAINT IF EXISTS documents_mime_type_check;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_mime_type_check
  CHECK (mime_type IN (
    -- Images
    'image/jpeg', 'image/png', 'image/webp', 'image/heic',
    'image/gif', 'image/bmp', 'image/tiff',
    -- PDF
    'application/pdf',
    -- Plain tabular
    'text/csv',
    -- OOXML (Office Open XML)
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    -- Legacy Office (OLE2)
    'application/msword',
    'application/vnd.ms-excel'
  ));
