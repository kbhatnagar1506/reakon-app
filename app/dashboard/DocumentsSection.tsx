"use client"

import { useEffect, useState } from "react"
import { FileText, Image, X, Loader2, Download } from "lucide-react"

type Doc = {
  id: string
  original_filename: string | null
  mime_type: string
  size_bytes: number
  source: string
  created_at: string
}

type ViewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "pdf-text"; pages: number; filename: string; text: string }
  | { status: "image"; filename: string; mimeType: string; dataUrl: string }
  | { status: "office"; filename: string; format: string; mimeType: string; url: string }
  | { status: "signed-url"; url: string; mimeType: string; filename: string }
  | { status: "error"; message: string }

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })
}

function isPdf(mime: string) { return mime === "application/pdf" }
function isImage(mime: string) { return mime.startsWith("image/") }

function DocIcon({ mime, className }: { mime: string; className?: string }) {
  if (isImage(mime)) return <Image className={className ?? "w-5 h-5"} />
  return <FileText className={className ?? "w-5 h-5"} />
}

export default function DocumentsSection() {
  const [docs, setDocs] = useState<Doc[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [activeDoc, setActiveDoc] = useState<Doc | null>(null)
  const [viewState, setViewState] = useState<ViewState>({ status: "idle" })

  useEffect(() => {
    fetch("/api/documents")
      .then((r) => r.json())
      .then((d) => setDocs(d.documents ?? []))
      .catch(() => setError("Could not load documents."))
      .finally(() => setLoading(false))
  }, [])

  async function openDoc(doc: Doc) {
    setActiveDoc(doc)
    setViewState({ status: "loading" })

    try {
      const res = await fetch(`/api/documents/${doc.id}/view`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setViewState({ status: "signed-url", url: data.url, mimeType: doc.mime_type, filename: doc.original_filename ?? "document" })
    } catch (e) {
      setViewState({ status: "error", message: e instanceof Error ? e.message : "Failed to open document." })
    }
  }

  async function extractDoc(doc: Doc) {
    setActiveDoc(doc)
    setViewState({ status: "loading" })

    try {
      const res = await fetch(`/api/documents/${doc.id}/extract`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)

      if (data.type === "pdf") {
        setViewState({ status: "pdf-text", pages: data.pages, filename: data.filename, text: data.text })
      } else if (data.type === "image") {
        setViewState({ status: "image", filename: data.filename, mimeType: data.mimeType, dataUrl: data.dataUrl })
      } else if (data.type === "office") {
        // For office docs, also fetch a signed URL so we can offer a download link
        const viewRes = await fetch(`/api/documents/${doc.id}/view`)
        const viewData = await viewRes.json()
        setViewState({ status: "office", filename: data.filename, format: data.format, mimeType: data.mimeType, url: viewData.url ?? "" })
      } else {
        throw new Error("Unknown extraction result.")
      }
    } catch (e) {
      setViewState({ status: "error", message: e instanceof Error ? e.message : "Extraction failed." })
    }
  }

  function closePanel() {
    setActiveDoc(null)
    setViewState({ status: "idle" })
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold text-gray-900">Documents</h2>
        <span className="text-sm text-gray-400">{docs.length} file{docs.length !== 1 ? "s" : ""}</span>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-6 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading…
        </div>
      )}

      {error && <p className="text-sm text-red-500">{error}</p>}

      {!loading && !error && docs.length === 0 && (
        <div className="border border-dashed border-gray-200 rounded-xl p-8 text-center">
          <FileText className="w-8 h-8 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-gray-400">No documents yet.</p>
          <p className="text-xs text-gray-300 mt-1">Send a bill or invoice on WhatsApp to get started.</p>
        </div>
      )}

      {!loading && docs.length > 0 && (
        <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
          {docs.map((doc) => (
            <div
              key={doc.id}
              className={`flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors ${activeDoc?.id === doc.id ? "bg-gray-50" : ""}`}
            >
              {/* Icon */}
              <div className="flex-shrink-0 w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center text-gray-500">
                <DocIcon mime={doc.mime_type} className="w-4 h-4" />
              </div>

              {/* Name + meta */}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-800 truncate">
                  {doc.original_filename ?? `document-${doc.id.slice(0, 8)}`}
                </p>
                <p className="text-xs text-gray-400">
                  {formatBytes(doc.size_bytes)} · {doc.mime_type.split("/")[1].toUpperCase()} · {formatDate(doc.created_at)}
                </p>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={() => openDoc(doc)}
                  title="View"
                  className="text-xs text-gray-500 hover:text-gray-900 px-2 py-1 rounded-md hover:bg-gray-100 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  View
                </button>
                <button
                  onClick={() => extractDoc(doc)}
                  title="Extract content"
                  className="text-xs text-gray-500 hover:text-gray-900 px-2 py-1 rounded-md hover:bg-gray-100 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <img src="/reakon-ai-mark.png" alt="" className="w-3.5 h-3.5 object-contain" />
                  Extract
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Viewer / Extraction panel */}
      {activeDoc && viewState.status !== "idle" && (
        <div className="border border-gray-200 rounded-xl overflow-hidden">
          {/* Panel header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 bg-gray-50">
            <div className="flex items-center gap-2 min-w-0">
              <DocIcon mime={activeDoc.mime_type} className="w-4 h-4 text-gray-500 flex-shrink-0" />
              <span className="text-sm font-medium text-gray-700 truncate">
                {activeDoc.original_filename ?? `document-${activeDoc.id.slice(0, 8)}`}
              </span>
            </div>
            <button onClick={closePanel} className="text-gray-400 hover:text-gray-700 cursor-pointer transition-colors flex-shrink-0 ml-2">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Panel body */}
          <div className="p-4">
            {viewState.status === "loading" && (
              <div className="flex items-center justify-center gap-2 text-sm text-gray-400 py-8">
                <Loader2 className="w-4 h-4 animate-spin" />
                Working…
              </div>
            )}

            {viewState.status === "error" && (
              <p className="text-sm text-red-500">{viewState.message}</p>
            )}

            {viewState.status === "signed-url" && (
              <div className="space-y-3">
                {isImage(viewState.mimeType) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={viewState.url}
                    alt={viewState.filename}
                    className="max-w-full rounded-lg border border-gray-200"
                  />
                ) : isPdf(viewState.mimeType) ? (
                  <div className="space-y-2">
                    <iframe
                      src={viewState.url}
                      title={viewState.filename}
                      className="w-full rounded-lg border border-gray-200"
                      style={{ height: "600px" }}
                    />
                    <a
                      href={viewState.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" /> Open in new tab
                    </a>
                  </div>
                ) : (
                  <a
                    href={viewState.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-sm text-gray-700 hover:text-gray-900 underline"
                  >
                    <Download className="w-4 h-4" /> Download file
                  </a>
                )}
              </div>
            )}

            {viewState.status === "image" && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={viewState.dataUrl}
                alt={viewState.filename}
                className="max-w-full rounded-lg border border-gray-200"
              />
            )}

            {viewState.status === "pdf-text" && (
              <div className="space-y-2">
                <p className="text-xs text-gray-400">{viewState.pages} page{viewState.pages !== 1 ? "s" : ""}</p>
                <pre className="text-xs text-gray-700 whitespace-pre-wrap font-mono bg-gray-50 border border-gray-200 rounded-lg p-4 max-h-96 overflow-y-auto leading-relaxed">
                  {viewState.text}
                </pre>
              </div>
            )}

            {viewState.status === "office" && (
              <div className="flex items-center justify-between p-4 border border-gray-200 rounded-lg">
                <div>
                  <p className="text-sm font-medium text-gray-800">{viewState.filename}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{viewState.format}</p>
                </div>
                {viewState.url && (
                  <a
                    href={viewState.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-xs text-gray-600 hover:text-gray-900 px-3 py-2 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" /> Download
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
