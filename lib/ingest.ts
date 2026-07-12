// Shared document-ingestion pipeline — ONE extraction path for every source.
//
// The WhatsApp webhook and the dashboard uploader both land bytes here:
//   extract (Gemini) → save extraction → duplicate check → ITC verdict → persist
//   → scheduleReconcile → notify (source-specific).
//
// The pipeline is SOURCE-AGNOSTIC: everything channel-specific (Message 1/2/3,
// batch holds, LOW_CONFIDENCE copy) lives in the caller's IngestNotifier. The
// uploader passes no notifier at all — its UI polls GET /api/documents/[id]/extract.
// Fire-and-forget by design: never throws; failures are persisted on the extraction
// row (markExtractionFailed) and reported via notify.failed.

import {
  extractDocumentFields,
  saveExtraction,
  saveItcVerdict,
  markExtractionFailed,
  findDuplicateExtraction,
} from "@/lib/extract"
import { classifyItc } from "@/lib/itc/engine"
import { scheduleReconcile } from "@/lib/gst/reconcile"
import { getProvider, type GstinStatus } from "@/lib/gst"
import type { ExtractionResult } from "@/lib/extract"
import type { ItcVerdict } from "@/lib/itc/engine"

export interface IngestNotifier {
  /** Extraction succeeded but figures are untrustworthy (needs_review) — no verdict ran. */
  lowConfidence?: (reason: string | null) => Promise<void>
  /** The full verdict is in — the caller decides what (if anything) to tell the user. */
  verdict?: (opts: { result: ExtractionResult; verdict: ItcVerdict; duplicateOfDocId: string | null }) => Promise<void>
  /** Extraction threw — already persisted via markExtractionFailed. */
  failed?: (error: string) => Promise<void>
}

/** Live vendor-GSTIN registration check. Fail-open: any error/timeout → "Unknown"
 *  so a WhiteBooks blip never blocks or delays the verdict. */
export async function checkVendorGstinStatus(gstin: string): Promise<GstinStatus> {
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("gstin check timeout")), 6000)
    })
    try {
      const res = await Promise.race([getProvider().searchGstin(gstin), timeout])
      return res.status
    } finally {
      if (timer) clearTimeout(timer)
    }
  } catch (e) {
    console.error("[ingest] vendor GSTIN check failed:", e instanceof Error ? e.message : e)
    return "Unknown"
  }
}

export function runExtractionPipeline(opts: {
  documentId: string
  userId: string
  bytes: Buffer
  mimeType: string
  userGstin: string | null
  /** Live vendor-GSTIN check during classify (skip for bulk to spare WhiteBooks). */
  checkGstin?: boolean
  /** scheduleReconcile reason — "new bill" (WhatsApp) / "upload" (dashboard). */
  trigger?: string
  notify?: IngestNotifier
  /** Log tag prefix, e.g. "[whatsapp/extract]" / "[upload/extract]". */
  tag?: string
}): void {
  const { documentId, userId, bytes, mimeType, userGstin, checkGstin, notify, trigger = "new bill" } = opts
  const tag = `${opts.tag ?? "[ingest]"} doc=${documentId}`
  const t0 = Date.now()
  ;(async () => {
    try {
      console.log(`${tag} start mime=${mimeType} bytes=${bytes.length} userGstin=${userGstin ?? "none"}`)

      // One file can hold several distinct invoices — extract + persist every bill.
      const results = await extractDocumentFields({ bytes, mimeType, userGstin })
      const saved = await saveExtraction({ documentId, userId, results })
      console.log(`${tag} extracted ${saved.length} bill(s) in ${Date.now() - t0}ms`)

      // Classify each bill on its own. A per-bill failure is logged and skipped so
      // one bad invoice never sinks the others (its row stays saved, verdict-less).
      const lowConf: ExtractionResult[] = []
      const verdicts: Array<{ result: ExtractionResult; verdict: ItcVerdict; duplicateOfDocId: string | null }> = []
      let reconcileWorthy = false

      for (const { extractionId, billIndex, result } of saved) {
        const bt = saved.length > 1 ? `${tag} bill#${billIndex}` : tag
        console.log(
          `${bt} type=${result.document_type} dir=${result.direction} conf=${result.confidence} ` +
          `needs_review=${result.needs_review}${result.review_reason ? ` reason=${result.review_reason}` : ""} ` +
          `vendor="${result.vendor_name ?? "?"}" vgstin=${result.vendor_gstin ?? "none"} ` +
          `inv=${result.invoice_number ?? "?"} total=${result.total_amount ?? "?"} model=${result.model}`,
        )

        // Don't run the ITC verdict on figures we don't trust.
        if (result.needs_review) {
          console.warn(`${bt} BOUNCED — needs_review (${result.review_reason})`)
          lowConf.push(result)
          continue
        }

        try {
          // ITC decision engine (duplicate check first — a re-send must not double-count).
          const duplicateOfDocId = await findDuplicateExtraction({ userId, extractionId, result })
          const verdict = await classifyItc(result, {
            isDuplicate: !!duplicateOfDocId,
            checkGstinStatus: checkGstin ? checkVendorGstinStatus : undefined,
          })
          await saveItcVerdict({ extractionId, result, verdict })
          console.log(`${bt} verdict=${verdict.scenario}${verdict.category ? ` cat=${verdict.category.key}` : ""}${duplicateOfDocId ? ` dupOf=${duplicateOfDocId}` : ""}`)
          if (result.direction !== "sales" && verdict.scenario !== "duplicate") reconcileWorthy = true
          verdicts.push({ result, verdict, duplicateOfDocId })
        } catch (e) {
          console.error(`${bt} classify failed (bill skipped):`, e instanceof Error ? e.message : e)
        }
      }

      // A new purchase bill changes the reconciliation picture → re-match once for
      // the whole file. Debounced + mutex-safe; skipped for sales/duplicates only.
      if (reconcileWorthy) scheduleReconcile(userId, trigger)

      // Notify. Single-bill: exactly one lowConfidence OR one verdict — unchanged.
      // Multi-bill: one message per bill (the uploader passes no notifier and polls).
      for (const result of lowConf) await notify?.lowConfidence?.(result.review_reason)
      for (const v of verdicts) await notify?.verdict?.(v)
      console.log(`${tag} done — total ${Date.now() - t0}ms`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`${tag} FAILED after ${Date.now() - t0}ms:`, msg, err instanceof Error ? err.stack : "")
      await markExtractionFailed({ documentId, userId, error: msg })
      await notify?.failed?.(msg).catch(() => {})
    }
  })()
}
