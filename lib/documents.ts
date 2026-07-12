// Server read layer for the Documents page (A3). Joins each document with its
// extraction + ITC verdict in one query so the client can filter/sort instantly.

import { createServerClient } from "@/lib/supabase/server"
import { signedUrl } from "@/lib/storage"

export interface LineItem {
  description?: string | null
  hsn_sac?: string | null
  quantity?: number | null
  unit_price?: number | null
  taxable_value?: number | null
  gst_rate?: number | null
}

export interface DocExtraction {
  bill_index: number
  status: "pending" | "processing" | "done" | "failed"
  document_type: string | null
  direction: "purchase" | "sales" | "unknown"
  vendor_name: string | null
  vendor_gstin: string | null
  buyer_name: string | null
  buyer_gstin: string | null
  invoice_number: string | null
  invoice_date: string | null
  place_of_supply: string | null
  line_items: LineItem[]
  taxable_amount: number | null
  cgst_amount: number | null
  sgst_amount: number | null
  igst_amount: number | null
  cess_amount: number | null
  total_amount: number | null
  confidence: number | null
  needs_review: boolean
  itc_scenario: string | null
  itc_blocked: boolean | null
  itc_amount: number | null
  blocked_category: string | null
  flagged_for_review: boolean | null
}

export interface DocRow {
  id: string
  original_filename: string | null
  mime_type: string
  size_bytes: number
  source: string
  created_at: string
  /** The file's first bill — kept for callers that expect a single extraction. */
  extraction: DocExtraction | null
  /** Every bill extracted from the file, ordered by bill_index (≥1). */
  bills: DocExtraction[]
}

const EXTRACTION_COLS =
  "bill_index, status, document_type, direction, vendor_name, vendor_gstin, buyer_name, buyer_gstin, " +
  "invoice_number, invoice_date, place_of_supply, line_items, taxable_amount, cgst_amount, " +
  "sgst_amount, igst_amount, cess_amount, total_amount, confidence, needs_review, " +
  "itc_scenario, itc_blocked, itc_amount, blocked_category, flagged_for_review"

export interface LatestBill {
  id: string
  vendor: string | null
  amount: number | null       // invoice total
  mimeType: string
  isImage: boolean
  thumbUrl: string | null     // pre-signed server-side (no client fetch flash)
  scenario: string | null     // itc_scenario (e.g. "blocked", "claimable_pending_connector")
  blocked: boolean
  blockedCategory: string | null
  itcAmount: number | null    // claimable credit on this bill
  docType: string | null      // document_type
  invoiceNo: string | null
  invoiceDate: string | null
  createdAt: string
}

/** The N most-recently-forwarded bills, with a signed thumbnail URL for images.
 *  Powers the Overview right-rail — Documents-style cards stacked vertically. */
export async function getLatestBills(userId: string, n = 4): Promise<LatestBill[]> {
  const docs = (await getUserDocuments(userId)).slice(0, n)
  return Promise.all(
    docs.map(async (d) => {
      const e = d.extraction
      const isImage = d.mime_type.startsWith("image/")
      let thumbUrl: string | null = null
      if (isImage) {
        try {
          thumbUrl = await signedUrl({ documentId: d.id, requestingUserId: userId, ttlSeconds: 600 })
        } catch {
          thumbUrl = null
        }
      }
      return {
        id: d.id,
        vendor: e?.vendor_name ?? d.original_filename ?? null,
        amount: e?.total_amount ?? null,
        mimeType: d.mime_type,
        isImage,
        thumbUrl,
        scenario: e?.itc_scenario ?? null,
        blocked: !!e?.itc_blocked,
        blockedCategory: e?.blocked_category ?? null,
        itcAmount: e?.itc_amount ?? null,
        docType: e?.document_type ?? null,
        invoiceNo: e?.invoice_number ?? null,
        invoiceDate: e?.invoice_date ?? null,
        createdAt: d.created_at,
      }
    }),
  )
}

export async function getUserDocuments(userId: string): Promise<DocRow[]> {
  const supabase = createServerClient()
  const { data, error } = await supabase
    .from("documents")
    .select(`id, original_filename, mime_type, size_bytes, source, created_at, document_extractions ( ${EXTRACTION_COLS} )`)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("storage_deleted_at", null)
    .order("created_at", { ascending: false })

  if (error) throw new Error(`getUserDocuments failed: ${error.message}`)

  return (data ?? []).map((d) => {
    // A file may hold several bills — normalise to an ordered array.
    const raw = Array.isArray(d.document_extractions)
      ? d.document_extractions
      : d.document_extractions ? [d.document_extractions] : []
    const bills: DocExtraction[] = (raw as DocExtraction[])
      .map((e) => ({ ...e, line_items: Array.isArray(e.line_items) ? e.line_items : [] }))
      .sort((a, b) => (a.bill_index ?? 0) - (b.bill_index ?? 0))
    return {
      id: d.id as string,
      original_filename: (d.original_filename as string) ?? null,
      mime_type: d.mime_type as string,
      size_bytes: Number(d.size_bytes ?? 0),
      source: (d.source as string) ?? "whatsapp",
      created_at: d.created_at as string,
      extraction: bills[0] ?? null,
      bills,
    }
  })
}
