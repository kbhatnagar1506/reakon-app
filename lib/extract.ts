// export const runtime = "nodejs" required in all consuming routes.
//
// Webhook-facing extraction module. The single Gemini call (OCR + classification
// + DB-shaped JSON) lives in lib/gemini.ts and runs via Vertex AI (ADC auth, no
// API key). This module persists the result to document_extractions and formats
// the WhatsApp confirmation.

import { createServerClient } from "@/lib/supabase/server"
import { extractDocument, type ExtractionResult } from "@/lib/gemini"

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

// ---- WhatsApp messages -----------------------------------------------------
//
// Two-message flow per document:
//   1. Instant ack (sent from the inbound webhook before Gemini runs):
//      "✅ Got it. Reading your bill now..."
//   2. Extraction receipt (this module): the "we read your bill" confirmation.
//
// A third "ITC status" message is intentionally NOT sent yet — it needs the GST
// connector (GSTR-1/2B) which doesn't exist. Don't promise filing checks here,
// and don't offer ok/fix/P/S replies (reply handling isn't built yet either).

function inr(n: number | null): string {
  if (n === null) return "—"
  return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

const TYPE_LABEL: Record<string, string> = {
  tax_invoice:    "Tax invoice",
  bill_of_supply: "Bill of supply",
  credit_note:    "Credit note",
  debit_note:     "Debit note",
  receipt:        "Receipt",
  utility_bill:   "Utility bill",
  other:          "Document",
}

function totalGst(r: ExtractionResult): number | null {
  const parts = [r.cgst_amount, r.sgst_amount, r.igst_amount, r.cess_amount].filter(
    (x): x is number => x !== null
  )
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null
}

/** Sent when extraction failed or was too low-confidence to trust the figures. */
export const LOW_CONFIDENCE_MESSAGE =
  "📄 We received your document but couldn't read it clearly.\n\n" +
  "Could you resend it as a sharper photo or a PDF?"

/**
 * Message 2 — the extraction receipt ("we read your bill").
 * Clean, no ITC/filing claims, no reply prompts (reply handling not built yet).
 */
export function formatExtractionMessage(r: ExtractionResult): string {
  const noun = TYPE_LABEL[r.document_type] ?? "Document"

  // For a sale we issued, the counterparty is the buyer; otherwise it's the
  // vendor who issued the document to us. (Direction stays "unknown" until the
  // user's GSTIN is on file — "from <vendor>" is still correct then, the doc
  // came from them.)
  const isSale = r.direction === "sales"
  const party  = isSale ? r.buyer_name : r.vendor_name
  const prep   = isSale ? "to" : "from"

  const gst = totalGst(r)

  const lines: string[] = []
  lines.push(party ? `📄 ${noun} ${prep} *${party}*` : `📄 ${noun} received`)

  const idParts = [r.invoice_number ? `#${r.invoice_number}` : null, r.invoice_date].filter(Boolean)
  if (idParts.length) lines.push(idParts.join(" · "))

  if (r.total_amount !== null) lines.push(`Amount: ${inr(r.total_amount)}`)
  if (gst !== null)            lines.push(`GST paid: ${inr(gst)}`)

  lines.push("")
  lines.push("Saved to your Reakon register 📋")

  return lines.join("\n")
}
