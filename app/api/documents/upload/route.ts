export const runtime = "nodejs"
export const maxDuration = 300

// Universal uploader — the dashboard's ingestion endpoint (WhatsApp forward's twin).
//
//   pdf / jpg / png  → saveDocument → the SAME extraction pipeline the webhook uses
//                      (lib/ingest.ts, no-op notifier; the UI polls
//                      GET /api/documents/[id]/extract for the verdict)
//   csv / xlsx       → parse → column-map (fuzzy Tally/Zoho headers) → bulk import
//                      (lib/bulk-import.ts). Unmappable essentials → 200 with
//                      status:"needs_mapping" + header guesses; the UI confirms a
//                      mapping and re-posts with an explicit `mapping` field.
//                      ≤500 rows import inline; more → 202 + async continuation,
//                      progress polled off the parent doc's extraction row.
//
// multipart/form-data: files[] (≤10 per request; ≤25MB each — saveDocument enforces),
// optional `mapping` (JSON, per-file by filename) when confirming a needs_mapping file.

import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { rateLimit } from "@/lib/ratelimit"
import { saveDocument } from "@/lib/storage"
import { runExtractionPipeline } from "@/lib/ingest"
import { parseTabular, mapColumns, runBulkImport, SYNC_ROWS, type ColumnMapping, type CanonicalField } from "@/lib/bulk-import"

const MAX_FILES = 10
const TABULAR = new Set(["text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel"])
const EXTRACTABLE = new Set(["application/pdf", "image/jpeg", "image/png"])

type PerFile =
  | { name: string; status: "processing"; documentId: string }
  | { name: string; status: "duplicate_file"; documentId: string }
  | { name: string; status: "needs_mapping"; documentId: string; headers: string[]; guess: ColumnMapping; missing: CanonicalField[] }
  | { name: string; status: "imported"; documentId: string; report: unknown }
  | { name: string; status: "importing"; documentId: string; totalRows: number }
  | { name: string; status: "stored_only"; documentId: string; note: string }
  | { name: string; status: "failed"; error: string }

export async function POST(req: NextRequest) {
  try {
    const token = (await cookies()).get("reakon_session")?.value
    const session = token ? await getSession(token) : null
    if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401 })
    const userId = session.user_id as string

    if (!rateLimit(`documents-upload:${userId}`, 30, 10 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many uploads — give it a few minutes." }, { status: 429 })
    }

    const form = await req.formData()
    const files = form.getAll("files").filter((f): f is File => f instanceof File)
    if (!files.length) return NextResponse.json({ error: "No files in the request." }, { status: 400 })
    if (files.length > MAX_FILES) return NextResponse.json({ error: `At most ${MAX_FILES} files per request.` }, { status: 400 })

    // Optional explicit mapping (the needs_mapping confirm round), keyed by filename.
    let mappings: Record<string, ColumnMapping> = {}
    const rawMapping = form.get("mapping")
    if (typeof rawMapping === "string" && rawMapping) {
      try { mappings = JSON.parse(rawMapping) } catch { /* ignore malformed */ }
    }

    const supabase = createServerClient()
    const { data: userRow } = await supabase.from("users").select("gstin").eq("id", userId).maybeSingle()
    const userGstin = (userRow?.gstin as string) ?? null

    let anyAsync = false
    const results: PerFile[] = []

    for (const file of files) {
      const name = file.name || "file"
      try {
        const bytes = Buffer.from(await file.arrayBuffer())
        const before = await supabase
          .from("documents").select("id", { count: "exact", head: true })
          .eq("user_id", userId)

        const saved = await saveDocument({
          userId,
          bytes,
          filename: name,
          declaredMime: file.type || null,
          source: "upload",
        })

        // saveDocument dedupes by content sha — detect "nothing new was created".
        const after = await supabase
          .from("documents").select("id", { count: "exact", head: true })
          .eq("user_id", userId)
        const wasDuplicate = (before.count ?? 0) === (after.count ?? 0)

        const { data: docRow } = await supabase
          .from("documents").select("mime_type, storage_path, size_bytes").eq("id", saved.documentId).single()
        const mime = (docRow?.mime_type as string) ?? ""

        if (EXTRACTABLE.has(mime)) {
          if (wasDuplicate) { results.push({ name, status: "duplicate_file", documentId: saved.documentId }); continue }
          runExtractionPipeline({
            documentId: saved.documentId,
            userId,
            bytes,
            mimeType: mime,
            userGstin,
            checkGstin: true,
            trigger: "upload",
            tag: "[upload/extract]",
            // No notifier — the dashboard polls GET /api/documents/[id]/extract.
          })
          results.push({ name, status: "processing", documentId: saved.documentId })
          continue
        }

        if (TABULAR.has(mime)) {
          const sheet = await parseTabular(bytes, mime)
          if (!sheet.headers.length || !sheet.rows.length) {
            results.push({ name, status: "failed", error: "Couldn't find a header row / any data rows in the sheet." })
            continue
          }
          const explicit = mappings[name]
          const guess = mapColumns(sheet.headers)
          const mapping = explicit ?? guess.mapping
          const missing = explicit ? [] : guess.unmapped
          if (missing.length) {
            results.push({ name, status: "needs_mapping", documentId: saved.documentId, headers: sheet.headers, guess: guess.mapping, missing })
            continue
          }

          const importOpts = {
            parentDocId: saved.documentId,
            parentStoragePath: (docRow?.storage_path as string) ?? saved.storagePath,
            parentSizeBytes: Number(docRow?.size_bytes ?? bytes.length),
            userId,
            userGstin,
            sheet,
            mapping,
          }
          if (sheet.rows.length <= SYNC_ROWS) {
            const report = await runBulkImport(importOpts)
            results.push({ name, status: "imported", documentId: saved.documentId, report })
          } else {
            // Big file (a year of purchases) — 202 + async continuation; the UI polls
            // the parent doc's extract endpoint for raw_ocr.bulk_report progress.
            anyAsync = true
            void runBulkImport(importOpts).catch((e) =>
              console.error(`[upload] async bulk import failed doc=${saved.documentId}:`, e instanceof Error ? e.message : e))
            results.push({ name, status: "importing", documentId: saved.documentId, totalRows: sheet.rows.length })
          }
          continue
        }

        // Stored, but nothing can read it (docx/tiff/…) — same story WhatsApp tells.
        results.push({
          name, status: "stored_only", documentId: saved.documentId,
          note: "Saved to your documents. For GST extraction upload a PDF/photo, or a CSV/XLSX for bulk import.",
        })
      } catch (e) {
        results.push({ name, status: "failed", error: e instanceof Error ? e.message : "Upload failed." })
      }
    }

    return NextResponse.json({ files: results }, { status: anyAsync ? 202 : 200 })
  } catch (err) {
    console.error("[documents/upload]", err)
    return NextResponse.json({ error: "Upload failed." }, { status: 500 })
  }
}
