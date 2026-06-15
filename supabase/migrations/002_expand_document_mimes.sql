-- Expand the mime_type check constraint to accept all common document and
-- image formats that a user might send via WhatsApp or upload directly.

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
    -- OOXML (Office Open XML)
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    -- Legacy Office (OLE2)
    'application/msword',
    'application/vnd.ms-excel'
  ));
