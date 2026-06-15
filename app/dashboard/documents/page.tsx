"use client"

import { useEffect, useState } from "react"
import { Loader2, FileText, Download } from "lucide-react"

type Doc = {
  id: string
  original_filename: string | null
  mime_type: string
  size_bytes: number
  source: string
  created_at: string
}

type DocCard = Doc & { signedUrl: string | null; urlLoading: boolean }

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
}

const OFFICE_LABELS: Record<string, string> = {
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word Document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":        "Excel Spreadsheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":"PowerPoint",
  "application/msword":      "Word Document",
  "application/vnd.ms-excel":"Excel Spreadsheet",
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

  // Office files — render via Microsoft Office Online viewer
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

  // Unknown type — download only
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
        }))
        setDocs(list)
        setLoading(false)

        // Fetch all signed URLs in parallel — renders as each arrives
        list.forEach((doc, idx) => {
          fetch(`/api/documents/${doc.id}/view`)
            .then(r => r.json())
            .then(d => {
              setDocs(prev =>
                prev.map((p, i) => i === idx ? { ...p, signedUrl: d.url ?? null, urlLoading: false } : p)
              )
            })
            .catch(() => {
              setDocs(prev =>
                prev.map((p, i) => i === idx ? { ...p, urlLoading: false } : p)
              )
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
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
