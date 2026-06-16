"use client"

import { useEffect, useState } from "react"
import { Loader2, FileText, Download, RefreshCw } from "lucide-react"

type Doc = {
  id: string
  original_filename: string | null
  mime_type: string
  size_bytes: number
  source: string
  created_at: string
}

type Extraction = {
  status: "pending" | "processing" | "done" | "failed"
  document_type: string | null
  vendor_name: string | null
  vendor_gstin: string | null
  invoice_number: string | null
  invoice_date: string | null
  taxable_amount: number | null
  cgst_amount: number | null
  sgst_amount: number | null
  igst_amount: number | null
  total_amount: number | null
  error_message: string | null
}

type DocCard = Doc & {
  signedUrl: string | null
  urlLoading: boolean
  extraction: Extraction | null
  extractionLoading: boolean
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
}

function fmtMoney(n: number | null) {
  if (n == null) return null
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const OFFICE_LABELS: Record<string, string> = {
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word Document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":        "Excel Spreadsheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
  "application/msword":      "Word Document",
  "application/vnd.ms-excel": "Excel Spreadsheet",
}

const DOC_TYPE_LABELS: Record<string, string> = {
  purchase_invoice: "Purchase Invoice",
  sales_invoice:    "Sales Invoice",
  credit_note:      "Credit Note",
  debit_note:       "Debit Note",
  receipt:          "Receipt",
  utility_bill:     "Utility Bill",
  other:            "Document",
}

function ExtractionPanel({ e, loading }: { e: Extraction | null; loading: boolean }) {
  if (loading) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-gray-400 mt-2">
        <Loader2 className="w-3 h-3 animate-spin" /> Loading…
      </div>
    )
  }
  if (!e) return null

  if (e.status === "pending" || e.status === "processing") {
    return (
      <div className="flex items-center gap-1.5 text-xs text-amber-500 mt-2">
        <RefreshCw className="w-3 h-3 animate-spin" /> Extracting GST fields…
      </div>
    )
  }

  if (e.status === "failed") {
    return (
      <p className="text-xs text-red-400 mt-2">
        Could not extract fields — try a clearer image or PDF.
      </p>
    )
  }

  // status === "done"
  const typeLabel = e.document_type ? (DOC_TYPE_LABELS[e.document_type] ?? e.document_type) : null

  return (
    <div className="mt-3 border-t border-gray-100 pt-3 space-y-2">
      {typeLabel && (
        <span className="inline-block text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 bg-indigo-50 text-indigo-600 rounded-full">
          {typeLabel}
        </span>
      )}

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        {e.vendor_name && (
          <>
            <span className="text-gray-400">Vendor</span>
            <span className="text-gray-800 font-medium truncate">{e.vendor_name}</span>
          </>
        )}
        {e.vendor_gstin && (
          <>
            <span className="text-gray-400">GSTIN</span>
            <span className="text-gray-800 font-mono text-[10px]">{e.vendor_gstin}</span>
          </>
        )}
        {e.invoice_number && (
          <>
            <span className="text-gray-400">Invoice #</span>
            <span className="text-gray-800">{e.invoice_number}</span>
          </>
        )}
        {e.invoice_date && (
          <>
            <span className="text-gray-400">Date</span>
            <span className="text-gray-800">{e.invoice_date}</span>
          </>
        )}
        {e.taxable_amount != null && (
          <>
            <span className="text-gray-400">Taxable</span>
            <span className="text-gray-800">{fmtMoney(e.taxable_amount)}</span>
          </>
        )}
        {(e.cgst_amount != null || e.sgst_amount != null) && (
          <>
            <span className="text-gray-400">CGST / SGST</span>
            <span className="text-gray-800">{fmtMoney(e.cgst_amount)} / {fmtMoney(e.sgst_amount)}</span>
          </>
        )}
        {e.igst_amount != null && e.igst_amount > 0 && (
          <>
            <span className="text-gray-400">IGST</span>
            <span className="text-gray-800">{fmtMoney(e.igst_amount)}</span>
          </>
        )}
        {e.total_amount != null && (
          <>
            <span className="text-gray-400 font-medium">Total</span>
            <span className="text-gray-900 font-semibold">{fmtMoney(e.total_amount)}</span>
          </>
        )}
      </div>
    </div>
  )
}

function DocRenderer({ doc }: { doc: DocCard }) {
  if (doc.urlLoading) {
    return (
      <div className="flex items-center justify-center bg-gray-50 rounded-lg" style={{ minHeight: 180 }}>
        <Loader2 className="w-5 h-5 text-gray-300 animate-spin" />
      </div>
    )
  }

  if (!doc.signedUrl) {
    return (
      <div className="flex items-center justify-center bg-gray-50 rounded-lg text-xs text-gray-400" style={{ minHeight: 80 }}>
        Could not load preview
      </div>
    )
  }

  if (doc.mime_type.startsWith("image/")) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={doc.signedUrl}
        alt={doc.original_filename ?? "document"}
        className="w-full object-contain rounded-lg bg-gray-50"
        style={{ maxHeight: 400 }}
      />
    )
  }

  if (doc.mime_type === "application/pdf") {
    return (
      <iframe
        src={doc.signedUrl}
        title={doc.original_filename ?? "document"}
        className="w-full rounded-lg border border-gray-100"
        style={{ height: 480 }}
      />
    )
  }

  if (OFFICE_LABELS[doc.mime_type]) {
    const viewerUrl = `https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(doc.signedUrl)}`
    return (
      <div className="flex flex-col gap-2">
        <iframe
          src={viewerUrl}
          title={doc.original_filename ?? "document"}
          className="w-full rounded-lg border border-gray-100"
          style={{ height: 480 }}
        />
        <a
          href={doc.signedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-xs px-3 py-2 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 transition-colors self-end"
        >
          <Download className="w-3.5 h-3.5" />
          Download
        </a>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
      <div className="flex items-center gap-3 min-w-0">
        <FileText className="w-7 h-7 text-gray-300 flex-shrink-0" />
        <p className="text-sm font-medium text-gray-700 truncate">{doc.original_filename ?? "document"}</p>
      </div>
      <a
        href={doc.signedUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-1.5 text-xs px-3 py-2 bg-black text-white rounded-lg hover:opacity-80 transition-opacity ml-3 flex-shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        Download
      </a>
    </div>
  )
}

export default function DocumentsPage() {
  const [docs, setDocs] = useState<DocCard[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/documents")
        const data = await res.json()
        if (!res.ok) throw new Error(data.error ?? "Failed to load documents.")

        const list: DocCard[] = (data.documents ?? []).map((d: Doc) => ({
          ...d,
          signedUrl: null,
          urlLoading: true,
          extraction: null,
          extractionLoading: true,
        }))
        setDocs(list)
        setLoading(false)

        list.forEach((doc, idx) => {
          fetch(`/api/documents/${doc.id}/view`)
            .then(r => r.json())
            .then(d => {
              setDocs(prev =>
                prev.map((p, i) => i === idx ? { ...p, signedUrl: d.url ?? null, urlLoading: false } : p)
              )
            })
            .catch(() => {
              setDocs(prev => prev.map((p, i) => i === idx ? { ...p, urlLoading: false } : p))
            })

          fetch(`/api/documents/${doc.id}/extract`)
            .then(r => r.json())
            .then(d => {
              setDocs(prev =>
                prev.map((p, i) => i === idx ? { ...p, extraction: d.extraction ?? null, extractionLoading: false } : p)
              )
            })
            .catch(() => {
              setDocs(prev => prev.map((p, i) => i === idx ? { ...p, extractionLoading: false } : p))
            })
        })
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.")
        setLoading(false)
      }
    }
    load()
  }, [])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-6 h-6 text-gray-300 animate-spin" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-8">
        <p className="text-sm text-red-500">{error}</p>
      </div>
    )
  }

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-gray-900">Documents</h1>
        <p className="text-sm text-gray-400 mt-1">
          {docs.length === 0 ? "No documents yet" : `${docs.length} file${docs.length !== 1 ? "s" : ""} from WhatsApp`}
        </p>
      </div>

      {docs.length === 0 ? (
        <div className="flex flex-col items-center justify-center border border-dashed border-gray-200 rounded-xl py-20 text-center">
          <FileText className="w-10 h-10 text-gray-200 mb-4" />
          <p className="text-sm text-gray-400">Send a bill or invoice on WhatsApp to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {docs.map(doc => (
            <div
              key={doc.id}
              className="bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col"
            >
              <div className="p-3 flex-1">
                <DocRenderer doc={doc} />
              </div>
              <div className="px-4 py-3 border-t border-gray-100">
                <p className="text-sm font-medium text-gray-800 truncate">
                  {doc.original_filename ?? `file-${doc.id.slice(0, 8)}`}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formatBytes(doc.size_bytes)} · {doc.mime_type.split("/")[1]?.toUpperCase()} · {formatDate(doc.created_at)}
                </p>
                <ExtractionPanel e={doc.extraction} loading={doc.extractionLoading} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
