"use client"

// Universal uploader — dropzone + per-file progress for the Documents page.
//
//   pdf / jpg / png → extraction pipeline; we poll GET /api/documents/[id]/extract
//                     until the verdict lands (same states the grid renders).
//   csv / xlsx      → bulk import; small files report inline, big files (202)
//                     poll the parent doc's extraction row for bulk_report progress.
//                     Unrecognized headers → an inline column-mapping confirm step.
//
// On any file reaching a terminal state we router.refresh() so the server-fetched
// grid below picks up the new documents.

import { useCallback, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { UploadCloud, FileText, FileSpreadsheet, Loader2, CheckCircle2, AlertTriangle, X, Download } from "lucide-react"

const CARD_SHADOW = "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)"
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.csv,.xlsx"

type FileState = {
  key: string
  name: string
  kind: "doc" | "sheet" | "unknown"
  status: "uploading" | "processing" | "importing" | "needs_mapping" | "done" | "error"
  documentId?: string
  detail: string
  // needs_mapping payload
  headers?: string[]
  guess?: Record<string, string>
  missing?: string[]
  file?: File            // retained for the mapping re-post
  progressPct?: number | null
}

const FIELD_LABEL: Record<string, string> = {
  vendor_name: "Vendor / Party name",
  vendor_gstin: "Vendor GSTIN",
  invoice_number: "Invoice / Bill no",
  invoice_date: "Invoice date",
  taxable_amount: "Taxable value",
  cgst_amount: "CGST", sgst_amount: "SGST", igst_amount: "IGST", cess_amount: "Cess",
  total_amount: "Total / Invoice value",
}
const ALL_FIELDS = Object.keys(FIELD_LABEL)

function kindOf(name: string): FileState["kind"] {
  if (/\.(csv|xlsx|xls)$/i.test(name)) return "sheet"
  if (/\.(pdf|jpe?g|png)$/i.test(name)) return "doc"
  return "unknown"
}

export default function UploadPanel({ demo = false }: { demo?: boolean }) {
  const router = useRouter()
  const [files, setFiles] = useState<FileState[]>([])
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const pollers = useRef(new Set<string>())

  const patch = useCallback((key: string, p: Partial<FileState>) => {
    setFiles((prev) => prev.map((f) => (f.key === key ? { ...f, ...p } : f)))
  }, [])

  /** Poll a pdf/img extraction until done/failed. */
  const pollExtraction = useCallback((key: string, documentId: string) => {
    if (pollers.current.has(key)) return
    pollers.current.add(key)
    let tries = 0
    const tick = async () => {
      tries++
      try {
        const r = await fetch(`/api/documents/${documentId}/extract`)
        const d = await r.json()
        // One file can hold several bills — the endpoint returns them all.
        const bills = Array.isArray(d?.extractions) ? d.extractions : d?.extraction ? [d.extraction] : []
        const ex = bills[0]
        if (ex?.status === "done") {
          if (bills.length > 1) {
            const nReview = bills.filter((b: { needs_review?: boolean }) => b?.needs_review).length
            patch(key, { status: "done", detail: `${bills.length} bills extracted${nReview ? ` · ${nReview} need a quick review` : ""}` })
          } else {
            const verdict = ex.itc_scenario ? String(ex.itc_scenario).replace(/_/g, " ") : "extracted"
            patch(key, { status: "done", detail: ex.needs_review ? "extracted — needs a quick review" : verdict })
          }
          pollers.current.delete(key)
          router.refresh()
          return
        }
        if (ex?.status === "failed") {
          patch(key, { status: "error", detail: "couldn't read this file — try a clearer copy" })
          pollers.current.delete(key)
          router.refresh()
          return
        }
      } catch { /* transient — keep polling */ }
      if (tries < 40) setTimeout(tick, 3000)
      else { patch(key, { status: "done", detail: "still processing — it'll appear below shortly" }); pollers.current.delete(key); router.refresh() }
    }
    setTimeout(tick, 2500)
  }, [patch, router])

  /** Poll a big bulk import's progress off the parent doc's bulk_report. */
  const pollImport = useCallback((key: string, documentId: string) => {
    if (pollers.current.has(key)) return
    pollers.current.add(key)
    let tries = 0
    const tick = async () => {
      tries++
      try {
        const r = await fetch(`/api/documents/${documentId}/extract`)
        const d = await r.json()
        const rep = d?.extraction?.raw_ocr?.bulk_report
        if (rep) {
          const pct = rep.totalRows ? Math.round((rep.processed / rep.totalRows) * 100) : null
          if (rep.status === "done") {
            patch(key, {
              status: "done", progressPct: 100,
              detail: `${rep.imported} imported · ${rep.skipped} already on file · ${rep.duplicates} duplicates · ${rep.failed?.length ?? 0} failed${rep.ambiguousDates ? " · dates flagged for review" : ""}`,
            })
            pollers.current.delete(key)
            router.refresh()
            return
          }
          patch(key, { progressPct: pct, detail: `importing… ${rep.processed}/${rep.totalRows} rows` })
        }
      } catch { /* transient */ }
      if (tries < 600) setTimeout(tick, 2000)
      else { pollers.current.delete(key) }
    }
    setTimeout(tick, 1500)
  }, [patch, router])

  const send = useCallback(async (toSend: File[], mapping?: Record<string, Record<string, string>>) => {
    const fd = new FormData()
    for (const f of toSend) fd.append("files", f)
    if (mapping) fd.append("mapping", JSON.stringify(mapping))
    const res = await fetch("/api/documents/upload", { method: "POST", body: fd })
    const data = await res.json().catch(() => ({}))
    if (!res.ok && res.status !== 202) throw new Error(data.error || "Upload failed.")
    return (data.files ?? []) as Array<Record<string, unknown>>
  }, [])

  const handleFiles = useCallback(async (list: FileList | File[]) => {
    if (demo) return
    const incoming = [...list].slice(0, 10)
    if (!incoming.length) return

    const staged: FileState[] = incoming.map((f, i) => ({
      key: `${Date.now()}-${i}-${f.name}`,
      name: f.name,
      kind: kindOf(f.name),
      status: "uploading",
      detail: "uploading…",
      file: f,
    }))
    setFiles((prev) => [...staged, ...prev])

    try {
      const results = await send(incoming)
      for (const r of results) {
        const st = staged.find((s) => s.name === r.name) ?? staged[0]
        const status = String(r.status)
        if (status === "processing") {
          patch(st.key, { status: "processing", documentId: String(r.documentId), detail: "reading the bill…" })
          pollExtraction(st.key, String(r.documentId))
        } else if (status === "imported") {
          const rep = r.report as Record<string, number | Array<unknown> | boolean> | undefined
          patch(st.key, {
            status: "done", documentId: String(r.documentId),
            detail: rep ? `${rep.imported} imported · ${rep.skipped} already on file · ${(rep.failed as unknown[])?.length ?? 0} failed${rep.ambiguousDates ? " · dates flagged for review" : ""}` : "imported",
          })
          router.refresh()
        } else if (status === "importing") {
          patch(st.key, { status: "importing", documentId: String(r.documentId), detail: `importing ${r.totalRows} rows…`, progressPct: 0 })
          pollImport(st.key, String(r.documentId))
        } else if (status === "needs_mapping") {
          patch(st.key, {
            status: "needs_mapping", documentId: String(r.documentId),
            detail: "confirm which column is which",
            headers: r.headers as string[], guess: r.guess as Record<string, string>, missing: r.missing as string[],
          })
        } else if (status === "duplicate_file") {
          patch(st.key, { status: "done", documentId: String(r.documentId), detail: "already on file — nothing new to do" })
        } else if (status === "stored_only") {
          patch(st.key, { status: "done", documentId: String(r.documentId), detail: String(r.note ?? "saved") })
        } else {
          patch(st.key, { status: "error", detail: String(r.error ?? "upload failed") })
        }
      }
    } catch (e) {
      for (const st of staged) patch(st.key, { status: "error", detail: e instanceof Error ? e.message : "Upload failed." })
    }
  }, [demo, send, patch, pollExtraction, pollImport, router])

  const confirmMapping = useCallback(async (f: FileState, mapping: Record<string, string>) => {
    if (!f.file) return
    patch(f.key, { status: "uploading", detail: "importing with your mapping…" })
    try {
      const results = await send([f.file], { [f.name]: mapping })
      const r = results.find((x) => x.name === f.name)
      if (!r) throw new Error("No result returned.")
      if (r.status === "imported") {
        const rep = r.report as Record<string, number | unknown[]> | undefined
        patch(f.key, { status: "done", detail: rep ? `${rep.imported} imported · ${rep.skipped} already on file · ${(rep.failed as unknown[])?.length ?? 0} failed` : "imported" })
        router.refresh()
      } else if (r.status === "importing") {
        patch(f.key, { status: "importing", documentId: String(r.documentId), detail: `importing ${r.totalRows} rows…`, progressPct: 0 })
        pollImport(f.key, String(r.documentId))
      } else {
        patch(f.key, { status: "error", detail: String(r.error ?? "import failed") })
      }
    } catch (e) {
      patch(f.key, { status: "error", detail: e instanceof Error ? e.message : "Import failed." })
    }
  }, [send, patch, pollImport, router])

  return (
    <section className="mt-6">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); void handleFiles(e.dataTransfer.files) }}
        onClick={() => !demo && inputRef.current?.click()}
        className={`relative cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed px-6 py-7 text-center transition-colors ${
          dragOver ? "border-emerald-400 bg-emerald-50/60" : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/60"
        } ${demo ? "cursor-default opacity-70" : ""}`}
        style={{ boxShadow: CARD_SHADOW }}
      >
        <input
          ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden"
          onChange={(e) => { if (e.target.files) void handleFiles(e.target.files); e.currentTarget.value = "" }}
        />
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-gray-900">
          <UploadCloud className="h-5 w-5 text-white" />
        </span>
        <p className="mt-3 text-sm font-semibold text-gray-900">
          {demo ? "Uploading is enabled on your own account" : "Drop bills here — or click to choose"}
        </p>
        <p className="mt-1 text-xs text-gray-500">
          PDFs &amp; photos are read like a WhatsApp forward · CSV/Excel imports your whole purchase register
        </p>
        <a
          href="/reakon-import-template.csv" download
          onClick={(e) => e.stopPropagation()}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 underline decoration-gray-300 underline-offset-2 hover:text-gray-800"
        >
          <Download className="h-3 w-3" /> CSV template
        </a>
      </div>

      {files.length > 0 && (
        <div className="mt-3 space-y-2">
          {files.map((f) => (
            <div key={f.key} className="rounded-xl border border-gray-100 bg-white px-4 py-3" style={{ boxShadow: CARD_SHADOW }}>
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-gray-50 ring-1 ring-gray-100">
                  {f.kind === "sheet"
                    ? <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    : <FileText className="h-4 w-4 text-gray-400" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-800">{f.name}</p>
                  <p className={`mt-0.5 truncate text-xs ${f.status === "error" ? "text-red-500" : "text-gray-500"}`}>{f.detail}</p>
                </div>
                <span className="flex-shrink-0">
                  {(f.status === "uploading" || f.status === "processing" || f.status === "importing") && <Loader2 className="h-4 w-4 animate-spin text-gray-300" />}
                  {f.status === "done" && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
                  {f.status === "error" && <AlertTriangle className="h-4 w-4 text-red-400" />}
                  {f.status === "needs_mapping" && <AlertTriangle className="h-4 w-4 text-amber-500" />}
                </span>
                <button
                  onClick={() => setFiles((prev) => prev.filter((x) => x.key !== f.key))}
                  className="flex-shrink-0 text-gray-300 transition-colors hover:text-gray-500" aria-label="Dismiss"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {f.status === "importing" && f.progressPct != null && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
                  <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${f.progressPct}%` }} />
                </div>
              )}
              {f.status === "needs_mapping" && f.headers && (
                <MappingForm file={f} onConfirm={(m) => void confirmMapping(f, m)} />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/** Inline column-mapping confirm — shown when header auto-detection missed essentials. */
function MappingForm({ file, onConfirm }: { file: FileState; onConfirm: (mapping: Record<string, string>) => void }) {
  const [mapping, setMapping] = useState<Record<string, string>>(file.guess ?? {})
  const essentialsMet =
    !!mapping.invoice_number && (!!mapping.vendor_name || !!mapping.vendor_gstin) && (!!mapping.total_amount || !!mapping.taxable_amount)
  return (
    <div className="mt-3 rounded-lg border border-amber-100 bg-amber-50/50 p-3">
      <p className="text-xs font-medium text-amber-800">
        Match your columns — we couldn&apos;t place: {file.missing?.map((m) => FIELD_LABEL[m] ?? m).join(", ")}
      </p>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {ALL_FIELDS.map((field) => (
          <label key={field} className="flex items-center justify-between gap-2 text-xs text-gray-600">
            <span className="flex-shrink-0">{FIELD_LABEL[field]}</span>
            <select
              value={mapping[field] ?? ""}
              onChange={(e) => setMapping((m) => {
                const next = { ...m }
                if (e.target.value) next[field] = e.target.value
                else delete next[field]
                return next
              })}
              className="h-8 min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700"
            >
              <option value="">— not in file —</option>
              {file.headers!.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
          </label>
        ))}
      </div>
      <button
        disabled={!essentialsMet}
        onClick={() => onConfirm(mapping)}
        className="mt-3 h-9 rounded-lg bg-gray-900 px-4 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
      >
        Import with this mapping
      </button>
      {!essentialsMet && (
        <p className="mt-1.5 text-[11px] text-amber-700">Needs at least an invoice number, a vendor (name or GSTIN), and an amount column.</p>
      )}
    </div>
  )
}
