import { createHash } from "crypto"
import { createServerClient } from "@/lib/supabase/server"

// export const runtime = "nodejs" required in all consuming routes

const BUCKET = "bills"
const MAX_BYTES = 25 * 1024 * 1024 // 25 MB

// Magic-number MIME detection — trust bytes, not declared Content-Type.
// Container formats (ZIP=OOXML, OLE2=legacy Office) use the sentinel strings below;
// sniffMime() then falls back to the declared MIME to pick the right subtype.
const MAGIC: Array<{ mime: string; bytes: number[]; offset?: number }> = [
  { mime: "application/pdf",         bytes: [0x25, 0x50, 0x44, 0x46] },               // %PDF
  { mime: "image/jpeg",              bytes: [0xFF, 0xD8, 0xFF] },
  { mime: "image/png",               bytes: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] },
  { mime: "image/webp",              bytes: [0x52, 0x49, 0x46, 0x46] },                // RIFF (+ WEBP check below)
  { mime: "image/gif",               bytes: [0x47, 0x49, 0x46, 0x38] },               // GIF8
  { mime: "image/bmp",               bytes: [0x42, 0x4D] },                            // BM
  { mime: "image/tiff",              bytes: [0x49, 0x49, 0x2A, 0x00] },               // TIFF LE (II*)
  { mime: "image/tiff",              bytes: [0x4D, 0x4D, 0x00, 0x2A] },               // TIFF BE (MM*)
  // ZIP container: DOCX / XLSX / PPTX are all PK zips — declared MIME distinguishes them.
  { mime: "__zip__",                 bytes: [0x50, 0x4B, 0x03, 0x04] },               // PK
  // OLE2 container: DOC / XLS / PPT — declared MIME distinguishes them.
  { mime: "__ole2__",                bytes: [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1] },
]

// MIME types we accept as valid documents.
// Excluded: image/webp (stickers), image/gif, image/bmp, audio/*, video/*
export const ALLOWED_MIMES = new Set([
  "application/pdf",
  "image/jpeg", "image/png", "image/tiff",
  "text/csv",                  // bulk import (dashboard uploader)
  // OOXML (Office Open XML)
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",  // docx
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",         // xlsx
  "application/vnd.openxmlformats-officedocument.presentationml.presentation", // pptx
  // Legacy Office (OLE2)
  "application/msword",        // doc
  "application/vnd.ms-excel",  // xls
])

// OOXML MIME types (ZIP-based; magic bytes are identical to any ZIP file).
const OOXML_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
])

// Legacy Office MIME types (OLE2-based).
const OLE2_MIMES = new Set([
  "application/msword",
  "application/vnd.ms-excel",
])


function sniffMime(buf: Uint8Array, declaredMime?: string | null, filename?: string | null): string | null {
  for (const sig of MAGIC) {
    const off = sig.offset ?? 0
    if (buf.length < off + sig.bytes.length) continue
    if (!sig.bytes.every((b, i) => buf[off + i] === b)) continue

    if (sig.mime === "image/webp") {
      // RIFF header: bytes 8-11 must be "WEBP"
      if (buf.length < 12) continue
      if (![0x57, 0x45, 0x42, 0x50].every((b, i) => buf[8 + i] === b)) continue
    }

    if (sig.mime === "__zip__") {
      if (declaredMime && OOXML_MIMES.has(declaredMime)) return declaredMime
      // Twilio sometimes declares application/octet-stream for Office files.
      // Peek at the ZIP local-file-header entries (uncompressed filenames) to
      // identify OOXML by the internal directory structure.
      const peek = Buffer.from(buf.slice(0, Math.min(buf.length, 4096))).toString("latin1")
      if (peek.includes("xl/"))   return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      if (peek.includes("word/")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      if (peek.includes("ppt/"))  return "application/vnd.openxmlformats-officedocument.presentationml.presentation"
      return null
    }

    if (sig.mime === "__ole2__") {
      // Trust declared MIME to identify the specific legacy Office subtype.
      return (declaredMime && OLE2_MIMES.has(declaredMime)) ? declaredMime : null
    }

    return sig.mime
  }

  // CSV has no magic bytes — heuristic gate. Only when the claim is plausible
  // (declared text/csv, or a .csv filename under the loose types browsers/Excel
  // use for CSVs), and the first 4KB looks like text with at least one delimiter.
  // NUL bytes = binary → reject.
  const claimsCsv =
    declaredMime === "text/csv" ||
    (/\.csv$/i.test(filename ?? "") &&
      (!declaredMime || ["application/vnd.ms-excel", "application/octet-stream", "text/plain", "application/csv"].includes(declaredMime)))
  if (claimsCsv && buf.length > 0) {
    const head = buf.slice(0, Math.min(buf.length, 4096))
    let hasDelimiter = false
    for (const b of head) {
      if (b === 0x00) return null // binary masquerading as CSV
      if (b === 0x2c || b === 0x3b || b === 0x09) hasDelimiter = true // , ; \t
    }
    if (hasDelimiter) return "text/csv"
  }

  return null
}

function sanitiseFilename(name: string): string {
  return name
    .replace(/[/\\]/g, "_")
    .replace(/\x00/g, "")
    .replace(/^\.+/, "_")
    .slice(0, 200) || "file"
}

// Sync bucket allowed MIME types once per process — runs on first saveDocument call.
let bucketSynced = false
async function syncBucketMimes(supabase: ReturnType<typeof createServerClient>) {
  if (bucketSynced) return
  bucketSynced = true
  await supabase.storage.updateBucket(BUCKET, {
    public: false,
    fileSizeLimit: MAX_BYTES,
    allowedMimeTypes: Array.from(ALLOWED_MIMES),
  })
}

export async function bootstrapBuckets(): Promise<void> {
  // The bucket is already created in schema.sql (insert ... on conflict do nothing).
  // This is a defensive runtime check used by lib/storage consumers on cold start.
  const supabase = createServerClient()
  const { data } = await supabase.storage.getBucket(BUCKET)
  if (!data) {
    await supabase.storage.createBucket(BUCKET, {
      public: false,
      fileSizeLimit: MAX_BYTES,
      allowedMimeTypes: Array.from(ALLOWED_MIMES),
    })
  }
}

export async function saveDocument(opts: {
  userId: string
  messageId?: string | null
  bytes: Uint8Array
  filename?: string | null
  declaredMime?: string | null
  source: "whatsapp" | "upload"
}): Promise<{ documentId: string; storagePath: string }> {
  const { userId, messageId, bytes, source } = opts

  if (bytes.length > MAX_BYTES) throw new Error(`File too large (${bytes.length} bytes; max 25 MB)`)

  const realMime = sniffMime(bytes, opts.declaredMime, opts.filename)
  if (!realMime || !ALLOWED_MIMES.has(realMime)) {
    throw new Error(`Unsupported or unrecognised file type${opts.declaredMime ? ` (declared: ${opts.declaredMime})` : ""}`)
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex")
  const supabase = createServerClient()

  // Dedupe: if this user already has this exact file, return the existing record.
  const { data: existing } = await supabase
    .from("documents")
    .select("id, storage_path")
    .eq("user_id", userId)
    .eq("sha256", sha256)
    .is("deleted_at", null)
    .single()

  if (existing) return { documentId: existing.id, storagePath: existing.storage_path }

  // Generate document ID first so we can use it in the storage path.
  const docId = crypto.randomUUID()
  const safeName = sanitiseFilename(opts.filename ?? `document.${realMime.split("/")[1]}`)
  const storagePath = `${userId}/${docId}-${safeName}`

  await syncBucketMimes(supabase)

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, bytes, {
      contentType: realMime,
      upsert: false,
    })

  if (uploadError) throw new Error(`Storage upload failed: ${uploadError.message}`)

  const retainUntil = new Date(Date.now() + 7 * 365.25 * 24 * 60 * 60 * 1000).toISOString()

  const { error: insertError } = await supabase.from("documents").insert({
    id: docId,
    user_id: userId,
    message_id: messageId ?? null,
    storage_bucket: BUCKET,
    storage_path: storagePath,
    original_filename: opts.filename ?? null,
    mime_type: realMime,
    size_bytes: bytes.length,
    sha256,
    source,
    retain_until: retainUntil,
  })

  if (insertError) {
    // Roll back the uploaded object so we don't orphan bytes.
    await supabase.storage.from(BUCKET).remove([storagePath])
    throw new Error(`documents insert failed: ${insertError.message}`)
  }

  return { documentId: docId, storagePath }
}

/** Mint a short-lived signed URL. Verifies ownership first (IDOR guard). */
export async function signedUrl(opts: {
  documentId: string
  requestingUserId: string
  ttlSeconds?: number
}): Promise<string> {
  const { documentId, requestingUserId, ttlSeconds = 120 } = opts
  const supabase = createServerClient()

  const { data: doc, error } = await supabase
    .from("documents")
    .select("user_id, storage_path, storage_deleted_at")
    .eq("id", documentId)
    .single()

  if (error || !doc) throw new Error("Document not found.")
  if (doc.user_id !== requestingUserId) throw new Error("Access denied.")
  if (doc.storage_deleted_at) throw new Error("Document has been deleted.")

  const { data, error: urlError } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(doc.storage_path, ttlSeconds)

  if (urlError || !data) throw new Error(`Signed URL failed: ${urlError?.message ?? "unknown storage error"}`)
  return data.signedUrl
}

/** Two-step document object deletion: remove bytes then mark storage_deleted_at. */
export async function deleteDocumentObject(documentId: string): Promise<void> {
  const supabase = createServerClient()

  const { data: doc, error } = await supabase
    .from("documents")
    .select("storage_path, storage_deleted_at")
    .eq("id", documentId)
    .single()

  if (error || !doc) throw new Error("Document not found.")
  if (doc.storage_deleted_at) return // already deleted

  const { error: removeError } = await supabase.storage.from(BUCKET).remove([doc.storage_path])
  // Supabase remove() succeeds (null error) even when the object is already absent, so
  // a null error means the bytes are gone. Only a GENUINE error should abort — but if
  // the error just says the object isn't there, treat it as gone too. Otherwise one
  // missing/renamed object could wedge a whole account's erasure forever: the purge
  // cron's hard_delete_user aborts while any of the user's docs is not storage-clean.
  if (removeError && !/not[\s.-]?found|does not exist|no such|404/i.test(removeError.message)) {
    throw new Error(`Storage remove failed: ${removeError.message}`)
  }

  await supabase
    .from("documents")
    .update({ storage_deleted_at: new Date().toISOString() })
    .eq("id", documentId)
}
