// CSV / Excel bulk invoice import — the "universal uploader"'s tabular path.
//
// A CA hands over a client's purchase register (Tally/Zoho/Excel export); we map
// its columns onto invoice fields, then run EVERY row through the same persistence
// the WhatsApp pipeline uses (saveExtraction → duplicate check → classifyItc →
// saveItcVerdict) so imported rows are first-class bills everywhere downstream.
//
// Design constraint: document_extractions has UNIQUE(document_id) — one extraction
// per document. So each imported ROW gets its own documents row: mime 'text/csv',
// storage_path '<parent path>#row-N' (unique per the bucket/path constraint; the
// physical bytes live once at the parent's path), sha256 = a SYNTHETIC row hash
// ("bulk:" + user|gstin|invoiceNo|date|total) making re-imports idempotent — the
// same logical invoice row never creates a second bill.
//
// Sizing: no hard row cap — the onboarding motion is a FULL year of purchases and
// must never truncate. >SYNC_ROWS rows → the route returns 202 and this continues
// async in chunked batches. The running report lives on the PARENT document's
// extraction row (model 'bulk-import', raw_ocr.bulk_report) so the UI polls the
// existing GET /api/documents/[id]/extract for progress. A SANITY_CEILING guards
// against a runaway file.

import { createHash } from "crypto"
import Papa from "papaparse"
import ExcelJS from "exceljs"
import { createServerClient } from "@/lib/supabase/server"
import { saveExtraction, saveItcVerdict, findDuplicateExtraction, type ExtractionResult } from "@/lib/extract"
import { classifyItc } from "@/lib/itc/engine"
import { checkArithmetic } from "@/lib/extract-validate"
import { scheduleReconcile } from "@/lib/gst/reconcile"
import { normGstin } from "@/lib/gemini"

const SANITY_CEILING = 50_000  // rows; beyond this ask the user to split the file
export const SYNC_ROWS = 500   // ≤ this → import inline in the request; more → 202 + async
const BATCH = 500

// ── Column mapping ────────────────────────────────────────────────────────────

export type CanonicalField =
  | "vendor_name" | "vendor_gstin" | "invoice_number" | "invoice_date"
  | "taxable_amount" | "cgst_amount" | "sgst_amount" | "igst_amount" | "cess_amount"
  | "total_amount"

/** Fuzzy header synonyms — Tally ("Party Name", "Voucher No"), Zoho, generic exports.
 *  Matching is case/punctuation-insensitive substring, most-specific first. */
const HEADER_SYNONYMS: Array<{ field: CanonicalField; patterns: RegExp[] }> = [
  { field: "vendor_gstin",   patterns: [/gstin|gst\s*no|gst\s*number|party\s*gst|supplier\s*gst/i] },
  { field: "vendor_name",    patterns: [/party\s*name|supplier|vendor|party|name\s*of\s*(party|supplier)|ledger/i] },
  { field: "invoice_number", patterns: [/invoice\s*(no|num|#)|bill\s*(no|num|#)|voucher\s*(no|num|#)|doc(ument)?\s*(no|num)|inv\s*no|reference\s*no/i] },
  { field: "invoice_date",   patterns: [/date/i] },
  { field: "taxable_amount", patterns: [/taxable|txval|assessable|basic\s*(amount|value)|net\s*(amount|value)/i] },
  { field: "cgst_amount",    patterns: [/cgst/i] },
  { field: "sgst_amount",    patterns: [/sgst|utgst/i] },
  { field: "igst_amount",    patterns: [/igst/i] },
  { field: "cess_amount",    patterns: [/cess/i] },
  { field: "total_amount",   patterns: [/total|gross|invoice\s*(value|amount)|grand/i] },
]

export type ColumnMapping = Partial<Record<CanonicalField, string>>

/** Guess which header feeds which canonical field. First match wins per field;
 *  a header is consumed by at most one field (most-specific patterns run first). */
export function mapColumns(headers: string[]): { mapping: ColumnMapping; unmapped: CanonicalField[] } {
  const mapping: ColumnMapping = {}
  const taken = new Set<string>()
  for (const { field, patterns } of HEADER_SYNONYMS) {
    for (const h of headers) {
      if (taken.has(h)) continue
      if (patterns.some((p) => p.test(h))) { mapping[field] = h; taken.add(h); break }
    }
  }
  // Essentials: an invoice row is unusable without a number, a party, and a value.
  const unmapped: CanonicalField[] = []
  if (!mapping.invoice_number) unmapped.push("invoice_number")
  if (!mapping.vendor_name && !mapping.vendor_gstin) unmapped.push("vendor_name")
  if (!mapping.total_amount && !mapping.taxable_amount) unmapped.push("total_amount")
  return { mapping, unmapped }
}

// ── Value normalization ───────────────────────────────────────────────────────

function numFrom(v: unknown): number | null {
  if (v == null || v === "") return null
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  const s = String(v).replace(/[₹,\s]/g, "").replace(/^\((.*)\)$/, "-$1") // (500) → -500
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Parse one date cell to ISO. dd/mm by default (India); `mmFirst` flips it for
 *  files anchored as US-format. ISO and Excel serials pass through directly. */
function dateFrom(v: unknown, mmFirst: boolean): string | null {
  if (v == null || v === "") return null
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10)
  if (typeof v === "number" && v > 25569 && v < 80000) {
    // Excel serial date (days since 1899-12-30)
    const ms = Math.round((v - 25569) * 86400 * 1000)
    return new Date(ms).toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)                    // ISO
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(s)     // d/m/y or m/d/y
  if (m) {
    let [, a, b, y] = m
    if (y.length === 2) y = Number(y) > 50 ? `19${y}` : `20${y}`
    const [dd, mm] = mmFirst ? [b, a] : [a, b]
    const D = Number(dd), M = Number(mm)
    if (M < 1 || M > 12 || D < 1 || D > 31) return null
    return `${y}-${String(M).padStart(2, "0")}-${String(D).padStart(2, "0")}`
  }
  m = /^(\d{1,2})[\s-]([A-Za-z]{3,})[\s-](\d{2,4})$/.exec(s)    // 05 Apr 2026 / 5-Apr-26
  if (m) {
    const MON = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"]
    const M = MON.indexOf(m[2].slice(0, 3).toLowerCase()) + 1
    if (!M) return null
    let y = m[3]; if (y.length === 2) y = Number(y) > 50 ? `19${y}` : `20${y}`
    return `${y}-${String(M).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`
  }
  return null
}

/** Date-format ambiguity: with d/m vs m/d, only a day > 12 disambiguates. If EVERY
 *  slashed date in the file has both parts ≤ 12, the format is unknowable — import
 *  with needs_review rather than silently assuming dd/mm. */
function detectDateAmbiguity(rawDates: unknown[]): { mmFirst: boolean; ambiguous: boolean } {
  let sawFirstGt12 = false, sawSecondGt12 = false, sawSlashed = false
  for (const v of rawDates) {
    if (typeof v !== "string") continue
    const m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.]\d{2,4}$/.exec(v.trim())
    if (!m) continue
    sawSlashed = true
    if (Number(m[1]) > 12) sawFirstGt12 = true
    if (Number(m[2]) > 12) sawSecondGt12 = true
  }
  if (!sawSlashed) return { mmFirst: false, ambiguous: false }         // ISO/named months only
  if (sawFirstGt12 && !sawSecondGt12) return { mmFirst: false, ambiguous: false } // dd/mm proven
  if (sawSecondGt12 && !sawFirstGt12) return { mmFirst: true, ambiguous: false }  // mm/dd proven
  return { mmFirst: false, ambiguous: true }                            // unknowable → flag
}

// ── File parsing ──────────────────────────────────────────────────────────────

export interface ParsedSheet {
  headers: string[]
  rows: Record<string, unknown>[]
}

export async function parseTabular(bytes: Buffer, mime: string): Promise<ParsedSheet> {
  if (mime === "text/csv") {
    const text = bytes.toString("utf8").replace(/^﻿/, "") // strip BOM
    const parsed = Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: "greedy" })
    const headers = (parsed.meta.fields ?? []).filter(Boolean) as string[]
    return { headers, rows: parsed.data }
  }
  if (mime === "application/vnd.ms-excel") {
    // Legacy binary .xls (OLE2) — exceljs reads xlsx only. Asking for a re-save is
    // clearer than a cryptic parse failure.
    throw new Error("Legacy .xls files aren't supported — open it in Excel and save as .xlsx or .csv, then upload again.")
  }
  // xlsx via exceljs (first worksheet; header = first non-empty row)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(bytes as unknown as ArrayBuffer)
  const ws = wb.worksheets[0]
  if (!ws) return { headers: [], rows: [] }
  let headers: string[] = []
  const rows: Record<string, unknown>[] = []
  ws.eachRow((row, rowNumber) => {
    const values = (row.values as unknown[]).slice(1) // exceljs is 1-indexed
    if (!headers.length) {
      if (values.some((v) => v != null && String(v).trim() !== "")) {
        headers = values.map((v) => String(v ?? "").trim())
      }
      return
    }
    const rec: Record<string, unknown> = {}
    headers.forEach((h, i) => {
      if (!h) return
      const cell = values[i]
      // exceljs rich cells: {text}, {result}, Date, primitives
      rec[h] = cell != null && typeof cell === "object" && "result" in (cell as object)
        ? (cell as { result: unknown }).result
        : cell != null && typeof cell === "object" && "text" in (cell as object)
          ? (cell as { text: unknown }).text
          : cell
    })
    if (Object.values(rec).some((v) => v != null && String(v).trim() !== "")) rows.push(rec)
    void rowNumber
  })
  return { headers, rows }
}

// ── The import ───────────────────────────────────────────────────────────────

export interface BulkImportReport {
  status: "running" | "done"
  totalRows: number
  processed: number
  imported: number
  needsReview: number
  duplicates: number
  skipped: number            // synthetic-hash re-import hits
  failed: Array<{ row: number; reason: string }>
  ambiguousDates: boolean
}

const r2 = (n: number) => Math.round(n * 100) / 100

function rowHash(userId: string, gstin: string | null, invoiceNo: string, date: string | null, total: number | null): string {
  return createHash("sha256")
    .update(`bulk:${userId}|${gstin ?? ""}|${invoiceNo.toUpperCase()}|${date ?? ""}|${total ?? ""}`)
    .digest("hex")
}

/** Persist the running report on the PARENT document's extraction row (model
 *  'bulk-import', status done) so the UI polls ONE endpoint for files and imports. */
async function writeReport(parentDocId: string, userId: string, report: BulkImportReport): Promise<void> {
  const supabase = createServerClient()
  await supabase.from("document_extractions").upsert(
    {
      document_id: parentDocId,
      bill_index: 0,
      user_id: userId,
      status: "done",
      document_type: "other",
      direction: "unknown",
      confidence: 1,
      needs_review: false,
      model: "bulk-import",
      raw_ocr: { bulk_report: report } as unknown as Record<string, unknown>,
      error_message: null,
    },
    { onConflict: "document_id,bill_index" },
  ).then(({ error }) => { if (error) console.error(`[bulk-import] report write failed: ${error.message}`) })
}

export async function runBulkImport(opts: {
  parentDocId: string
  parentStoragePath: string
  parentSizeBytes: number
  userId: string
  userGstin: string | null
  sheet: ParsedSheet
  mapping: ColumnMapping
}): Promise<BulkImportReport> {
  const { parentDocId, parentStoragePath, parentSizeBytes, userId, userGstin, sheet, mapping } = opts
  const supabase = createServerClient()
  const tag = `[bulk-import] parent=${parentDocId}`

  const report: BulkImportReport = {
    status: "running", totalRows: sheet.rows.length, processed: 0,
    imported: 0, needsReview: 0, duplicates: 0, skipped: 0, failed: [], ambiguousDates: false,
  }
  if (sheet.rows.length > SANITY_CEILING) {
    report.status = "done"
    report.failed.push({ row: 0, reason: `file has ${sheet.rows.length} rows — beyond the ${SANITY_CEILING} ceiling; split it` })
    await writeReport(parentDocId, userId, report)
    return report
  }

  const col = (row: Record<string, unknown>, f: CanonicalField) => (mapping[f] ? row[mapping[f]!] : null)
  const { mmFirst, ambiguous } = detectDateAmbiguity(sheet.rows.map((r) => col(r, "invoice_date")))
  report.ambiguousDates = ambiguous
  if (ambiguous) console.warn(`${tag} date format ambiguous (all days ≤ 12) — importing with needs_review`)

  const ownGstin = userGstin ? normGstin(userGstin) : null

  for (let start = 0; start < sheet.rows.length; start += BATCH) {
    const slice = sheet.rows.slice(start, start + BATCH)
    // Sequential within a batch (each row = 3-4 DB writes); batches keep the event
    // loop breathing and per-batch errors isolated.
    for (let i = 0; i < slice.length; i++) {
      const rowNo = start + i + 2 // 1-based + header row — matches what the user sees in Excel
      const row = slice[i]
      try {
        const invoiceNo = String(col(row, "invoice_number") ?? "").trim()
        const vendorName = String(col(row, "vendor_name") ?? "").trim() || null
        const vendorGstinRaw = String(col(row, "vendor_gstin") ?? "").trim() || null
        const vendorGstin = vendorGstinRaw ? normGstin(vendorGstinRaw) : null
        const date = dateFrom(col(row, "invoice_date"), mmFirst)
        const taxable = numFrom(col(row, "taxable_amount"))
        const cgst = numFrom(col(row, "cgst_amount"))
        const sgst = numFrom(col(row, "sgst_amount"))
        const igst = numFrom(col(row, "igst_amount"))
        const cess = numFrom(col(row, "cess_amount"))
        let total = numFrom(col(row, "total_amount"))
        if (total == null && taxable != null) {
          total = r2(taxable + (cgst ?? 0) + (sgst ?? 0) + (igst ?? 0) + (cess ?? 0))
        }

        if (!invoiceNo) { report.failed.push({ row: rowNo, reason: "no invoice number" }); continue }
        if (!vendorName && !vendorGstin) { report.failed.push({ row: rowNo, reason: "no vendor" }); continue }
        if (total == null && taxable == null) { report.failed.push({ row: rowNo, reason: "no amount" }); continue }

        // Idempotent re-import: same logical row → same synthetic sha → skip.
        const sha = rowHash(userId, vendorGstin, invoiceNo, date, total)
        const { data: existing } = await supabase
          .from("documents").select("id").eq("user_id", userId).eq("sha256", sha).is("deleted_at", null).maybeSingle()
        if (existing) { report.skipped++; continue }

        // One documents row per imported invoice row (see header comment).
        const rowDocId = crypto.randomUUID()
        const { error: docErr } = await supabase.from("documents").insert({
          id: rowDocId,
          user_id: userId,
          message_id: null,
          storage_bucket: "bills",
          storage_path: `${parentStoragePath}#row-${rowNo}`,
          original_filename: `${parentStoragePath.split("/").pop()} · row ${rowNo}`,
          mime_type: "text/csv",
          size_bytes: Math.max(1, parentSizeBytes),
          sha256: sha,
          source: "upload",
          retain_until: new Date(Date.now() + 7 * 365.25 * 24 * 60 * 60 * 1000).toISOString(),
        })
        if (docErr) { report.failed.push({ row: rowNo, reason: `documents insert: ${docErr.message}` }); continue }

        const arithmetic = checkArithmetic({ taxable_amount: taxable, cgst_amount: cgst, sgst_amount: sgst, igst_amount: igst, cess_amount: cess, total_amount: total })
        const review_reason = ambiguous ? "ambiguous_date_format" : (!arithmetic.ok ? arithmetic.reason : null)

        // Direction mirrors deriveDirection: our GSTIN in the vendor column = a
        // sales register row; anything else in a purchase import = purchase.
        const direction: ExtractionResult["direction"] =
          ownGstin && vendorGstin === ownGstin ? "sales" : "purchase"

        const result: ExtractionResult = {
          document_type: "tax_invoice",
          vendor_name: vendorName,
          vendor_gstin: vendorGstin,
          vendor_gstin_raw: vendorGstinRaw,
          vendor_address: null, vendor_phone: null, vendor_email: null,
          buyer_name: null, buyer_gstin: null,
          invoice_number: invoiceNo,
          invoice_date: date,
          place_of_supply: null,
          line_items: [],
          taxable_amount: taxable,
          cgst_amount: cgst, sgst_amount: sgst, igst_amount: igst, cess_amount: cess,
          total_amount: total,
          currency: "INR",
          reverse_charge: false,
          confidence: 1,                 // no OCR involved — figures are as-provided
          direction,
          needs_review: review_reason !== null,
          review_reason,
          model: "bulk-import",
        }

        // One CSV row = one bill = one document (a single-element array here).
        const [saved] = await saveExtraction({ documentId: rowDocId, userId, results: [result] })
        if (!saved) { report.failed.push({ row: rowNo, reason: "extraction save returned no row" }); continue }

        // Same downstream as WhatsApp: duplicate check (catches the same invoice
        // forwarded as a photo earlier) → ITC verdict. No live GSTIN check in bulk.
        const duplicateOfDocId = await findDuplicateExtraction({ userId, extractionId: saved.extractionId, result })
        const verdict = await classifyItc(result, { isDuplicate: !!duplicateOfDocId })
        await saveItcVerdict({ extractionId: saved.extractionId, result, verdict })

        report.imported++
        if (result.needs_review) report.needsReview++
        if (verdict.scenario === "duplicate") report.duplicates++
      } catch (e) {
        report.failed.push({ row: rowNo, reason: e instanceof Error ? e.message : String(e) })
      } finally {
        report.processed++
      }
    }
    await writeReport(parentDocId, userId, report) // progress for the polling UI
    console.log(`${tag} ${report.processed}/${report.totalRows} rows (${report.imported} imported, ${report.skipped} skipped, ${report.failed.length} failed)`)
  }

  report.status = "done"
  await writeReport(parentDocId, userId, report)
  // ONE reconcile for the whole import (45s debounce coalesces with anything else).
  if (report.imported > 0) scheduleReconcile(userId, "upload")
  console.log(`${tag} DONE — ${report.imported} imported / ${report.totalRows} rows`)
  return report
}
