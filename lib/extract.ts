// export const runtime = "nodejs" required in all consuming routes.
//
// Webhook-facing extraction module. The single Gemini call (OCR + classification
// + DB-shaped JSON) lives in lib/gemini.ts and runs via Vertex AI (ADC auth, no
// API key). This module persists the result to document_extractions.
//
// The ITC verdict + WhatsApp copy now live in lib/itc/* (engine + messages); this
// module only owns extraction, persistence, and duplicate detection.

import { createServerClient } from "@/lib/supabase/server"
import { extractDocument, type ExtractionResult } from "@/lib/gemini"
import { upsertVendorContact } from "@/lib/gst/vendors"
import type { ItcVerdict } from "@/lib/itc/engine"

export type { ExtractionResult } from "@/lib/gemini"

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
function safeDate(d: string | null): string | null {
  return d && ISO_DATE.test(d) ? d : null
}

/** Single-call Gemini vision extraction on raw document bytes. */
export async function extractDocumentFields(opts: {
  bytes: Uint8Array
  mimeType: string
  userGstin?: string | null
}): Promise<ExtractionResult> {
  return extractDocument(opts)
}

/** Persist a successful extraction (idempotent per document). */
export async function saveExtraction(opts: {
  documentId: string
  userId: string
  result: ExtractionResult
}): Promise<void> {
  const { documentId, userId, result } = opts
  const supabase = createServerClient()

  const { error } = await supabase.from("document_extractions").upsert(
    {
      document_id:     documentId,
      user_id:         userId,
      status:          "done",
      document_type:   result.document_type,
      direction:       result.direction,
      vendor_name:     result.vendor_name,
      vendor_gstin:    result.vendor_gstin,
      vendor_address:  result.vendor_address,
      vendor_phone:    result.vendor_phone,
      vendor_email:    result.vendor_email,
      buyer_name:      result.buyer_name,
      buyer_gstin:     result.buyer_gstin,
      invoice_number:  result.invoice_number,
      invoice_date:    safeDate(result.invoice_date),
      place_of_supply: result.place_of_supply,
      line_items:      result.line_items,
      taxable_amount:  result.taxable_amount,
      cgst_amount:     result.cgst_amount,
      sgst_amount:     result.sgst_amount,
      igst_amount:     result.igst_amount,
      cess_amount:     result.cess_amount,
      total_amount:    result.total_amount,
      currency:        result.currency,
      confidence:      result.confidence,
      needs_review:    result.needs_review,
      model:           result.model,
      raw_ocr:         result as unknown as Record<string, unknown>,
      error_message:   null,
    },
    { onConflict: "document_id" }
  )
  if (error) throw new Error(`saveExtraction failed: ${error.message}`)

  // Capture the vendor's contact off the invoice (purchase-like only) for the
  // recovery loop. Non-fatal — never let a contact write break extraction.
  if (result.direction !== "sales" && (result.vendor_phone || result.vendor_email) && (result.vendor_gstin || result.vendor_name)) {
    try {
      await upsertVendorContact({
        userId,
        vendorGstin: result.vendor_gstin,
        vendorName: result.vendor_name ?? "Unknown vendor",
        phone: result.vendor_phone,
        email: result.vendor_email,
        source: "invoice",
      })
    } catch (e) {
      console.error(`[saveExtraction] vendor_contact capture failed (non-fatal): ${(e as Error).message}`)
    }
  }
}

/**
 * Persist the ITC verdict onto the extraction row (separate from saveExtraction
 * because the verdict is computed after — it needs the live GSTIN check). Powers
 * the follow-up aggregates and the dashboard "needs review" queue.
 */
export async function saveItcVerdict(opts: {
  documentId: string
  result: ExtractionResult
  verdict: ItcVerdict
}): Promise<void> {
  const { documentId, result, verdict } = opts
  const gst = [result.cgst_amount, result.sgst_amount, result.igst_amount, result.cess_amount]
    .filter((x): x is number => x !== null)
    .reduce((a, b) => a + b, 0)
  // Only purchases carry an ITC amount; a duplicate must not double-count.
  const isPurchaseLike = result.direction !== "sales"
  const carriesAmount = isPurchaseLike && verdict.scenario !== "duplicate"

  const supabase = createServerClient()
  const { error } = await supabase
    .from("document_extractions")
    .update({
      itc_scenario:       verdict.scenario,
      itc_blocked:        verdict.scenario === "blocked",
      itc_amount:         carriesAmount ? gst : null,
      blocked_category:   verdict.category?.key ?? null,
      flagged_for_review: verdict.scenario === "invalid_gstin" || verdict.scenario === "cancelled_gstin",
    })
    .eq("document_id", documentId)
  if (error) throw new Error(`saveItcVerdict failed: ${error.message}`)
}

/** Reload the full extraction result (from raw_ocr) for re-classification, e.g.
 *  when a "yes, it's a corrected version" reply promotes a duplicate to the keeper. */
export async function loadExtractionResult(documentId: string): Promise<ExtractionResult | null> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("document_extractions")
    .select("raw_ocr")
    .eq("document_id", documentId)
    .maybeSingle()
  const raw = data?.raw_ocr as ExtractionResult | undefined
  return raw && typeof raw === "object" ? raw : null
}

/** Mark an extraction as superseded by a corrected re-send (stops it counting). */
export async function markSuperseded(documentId: string): Promise<void> {
  const supabase = createServerClient()
  await supabase
    .from("document_extractions")
    .update({ itc_scenario: "superseded", itc_amount: null, flagged_for_review: false })
    .eq("document_id", documentId)
}

/** Record a failed extraction so the dashboard can flag it for manual entry. */
export async function markExtractionFailed(opts: {
  documentId: string
  userId: string
  error: string
}): Promise<void> {
  const { documentId, userId, error } = opts
  const supabase = createServerClient()
  await supabase.from("document_extractions").upsert(
    {
      document_id:   documentId,
      user_id:       userId,
      status:        "failed",
      needs_review:  true,
      error_message: error.slice(0, 500),
    },
    { onConflict: "document_id" }
  )
}

/**
 * Has this user already sent this exact invoice? Matches on invoice_number plus
 * the vendor (GSTIN when present, else name), excluding the current document.
 * Returns the prior document's id (so a "yes, it's corrected" reply can supersede
 * it), or null when there's no match / no invoice number to match on.
 */
export async function findDuplicateExtraction(opts: {
  userId: string
  documentId: string
  result: ExtractionResult
}): Promise<string | null> {
  const { userId, documentId, result } = opts
  if (!result.invoice_number) return null

  const supabase = createServerClient()
  // Gate on soft-delete: the PARENT `documents.deleted_at` is the source of truth
  // (the extraction's own deleted_at can diverge, so check both). Without this a
  // re-sent invoice whose prior copy was soft-deleted is wrongly classed
  // 'duplicate', and the new genuine purchase bill is saved with itc_amount=null.
  let q = supabase
    .from("document_extractions")
    .select("document_id, documents!inner(deleted_at)")
    .eq("user_id", userId)
    .eq("status", "done")
    .eq("invoice_number", result.invoice_number)
    .neq("document_id", documentId)
    .is("deleted_at", null)
    .is("documents.deleted_at", null)

  if (result.vendor_gstin) q = q.eq("vendor_gstin", result.vendor_gstin)
  else if (result.vendor_name) q = q.ilike("vendor_name", result.vendor_name)

  const { data } = await q.order("created_at", { ascending: false }).limit(1)
  return data && data.length ? (data[0].document_id as string) : null
}
