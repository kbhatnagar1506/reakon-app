"use client"

import { useEffect, useMemo, useState, useCallback } from "react"
import {
  Loader2, FileText, Download, Search, LayoutGrid, List as ListIcon,
  X, Pencil, Trash2, AlertTriangle, CheckCircle2, Copy, ShieldAlert, ShieldCheck,
  Clock, Ban, ArrowLeftRight,
} from "lucide-react"
import type { DocRow, DocExtraction, LineItem } from "@/lib/documents"

// ── label / status maps ─────────────────────────────────────────────────────
const DOC_TYPE_LABELS: Record<string, string> = {
  tax_invoice: "Tax Invoice", bill_of_supply: "Bill of Supply",
  credit_note: "Credit Note", debit_note: "Debit Note",
  receipt: "Receipt", utility_bill: "Utility Bill", other: "Document",
}

type ItcUi = { label: string; cls: string; Icon: typeof ShieldCheck }
function itcUi(e: DocExtraction | null): ItcUi {
  const s = e?.itc_scenario ?? (e?.status === "done" ? "pending" : null)
  switch (s) {
    case "blocked":                     return { label: "Blocked", cls: "bg-red-50 text-red-700 border-red-200", Icon: Ban }
    case "claimable_pending_connector": return { label: "Claimable", cls: "bg-green-50 text-green-700 border-green-200", Icon: ShieldCheck }
    case "reverse_charge":              return { label: "RCM", cls: "bg-indigo-50 text-indigo-700 border-indigo-200", Icon: ArrowLeftRight }
    case "invalid_gstin":
    case "cancelled_gstin":             return { label: "At risk", cls: "bg-amber-50 text-amber-700 border-amber-200", Icon: ShieldAlert }
    case "duplicate":                   return { label: "Duplicate", cls: "bg-gray-50 text-gray-500 border-gray-200", Icon: Copy }
    case "sales_receipt":               return { label: "Sales", cls: "bg-slate-50 text-slate-600 border-slate-200", Icon: ArrowLeftRight }
    case "composition":                 return { label: "No credit", cls: "bg-gray-50 text-gray-500 border-gray-200", Icon: Ban }
    case "superseded":                  return { label: "Superseded", cls: "bg-gray-50 text-gray-400 border-gray-200", Icon: X }
    default:                            return { label: "Pending", cls: "bg-amber-50 text-amber-600 border-amber-200", Icon: Clock }
  }
}

// A4-style filter buckets for the ITC dropdown.
const ITC_FILTERS: Record<string, (e: DocExtraction | null) => boolean> = {
  claimable:  (e) => e?.itc_scenario === "claimable_pending_connector",
  at_risk:    (e) => e?.itc_scenario === "invalid_gstin" || e?.itc_scenario === "cancelled_gstin",
  blocked:    (e) => e?.itc_scenario === "blocked",
  duplicate:  (e) => e?.itc_scenario === "duplicate",
  pending:    (e) => !e?.itc_scenario && e?.status === "done",
}

// ── formatters ──────────────────────────────────────────────────────────────
const money = (n: number | null | undefined) =>
  n == null ? "—" : `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtDate = (iso: string | null) =>
  !iso ? "—" : new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
const monthLabel = (iso: string | null) =>
  !iso ? "this period" : new Date(iso).toLocaleDateString("en-IN", { month: "long", year: "numeric" })
function bytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

const OFFICE = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/msword", "application/vnd.ms-excel",
])

// Lazy signed-URL fetch (300s TTL) per document.
function useSignedUrl(id: string | null) {
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!id) return
    let alive = true
    setLoading(true)
    fetch(`/api/documents/${id}/view`).then((r) => r.json()).then((d) => {
      if (alive) { setUrl(d.url ?? null); setLoading(false) }
    }).catch(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [id])
  return { url, loading }
}

// ── card thumbnail ──────────────────────────────────────────────────────────
function Thumb({ doc }: { doc: DocRow }) {
  const { url, loading } = useSignedUrl(doc.id)
  if (loading) return <div className="flex items-center justify-center bg-gray-50 h-36"><Loader2 className="w-4 h-4 text-gray-300 animate-spin" /></div>
  if (url && doc.mime_type.startsWith("image/")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="w-full h-36 object-cover bg-gray-50" />
  }
  return (
    <div className="flex items-center justify-center bg-gray-50 h-36">
      <FileText className="w-8 h-8 text-gray-300" />
    </div>
  )
}

// ── main ────────────────────────────────────────────────────────────────────
type View = "grid" | "list"

export default function DocumentsView({ initialDocs }: { initialDocs: DocRow[] }) {
  const [docs, setDocs] = useState<DocRow[]>(initialDocs)
  const [view, setView] = useState<View>("grid")
  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState("all")
  const [itcFilter, setItcFilter] = useState("all")
  const [reviewOnly, setReviewOnly] = useState(false)
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [selected, setSelected] = useState<DocRow | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return docs.filter((d) => {
      const e = d.extraction
      if (typeFilter !== "all" && e?.document_type !== typeFilter) return false
      if (itcFilter !== "all" && !ITC_FILTERS[itcFilter]?.(e)) return false
      if (reviewOnly && !(e?.needs_review || e?.flagged_for_review)) return false
      const dt = e?.invoice_date ?? d.created_at.slice(0, 10)
      if (from && dt < from) return false
      if (to && dt > to) return false
      if (q) {
        const hay = `${e?.vendor_name ?? ""} ${e?.vendor_gstin ?? ""} ${e?.invoice_number ?? ""} ${d.original_filename ?? ""}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [docs, search, typeFilter, itcFilter, reviewOnly, from, to])

  const onDeleted = useCallback((id: string) => {
    setDocs((prev) => prev.filter((d) => d.id !== id))
    setSelected(null)
  }, [])
  const onUpdated = useCallback((id: string, ext: DocExtraction) => {
    setDocs((prev) => prev.map((d) => d.id === id ? { ...d, extraction: ext } : d))
    setSelected((s) => s && s.id === id ? { ...s, extraction: ext } : s)
  }, [])

  return (
    <div>
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Documents</h1>
          <p className="text-sm text-gray-400 mt-1">
            {docs.length === 0 ? "No documents yet" : `${docs.length} document${docs.length !== 1 ? "s" : ""} from WhatsApp`}
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden">
          <button onClick={() => setView("grid")} className={`p-2 ${view === "grid" ? "bg-black text-white" : "bg-white text-gray-400 hover:text-gray-700"}`}><LayoutGrid className="w-4 h-4" /></button>
          <button onClick={() => setView("list")} className={`p-2 ${view === "list" ? "bg-black text-white" : "bg-white text-gray-400 hover:text-gray-700"}`}><ListIcon className="w-4 h-4" /></button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendor, GSTIN, invoice no…"
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-black/10" />
        </div>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-black/10">
          <option value="all">All types</option>
          {Object.entries(DOC_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={itcFilter} onChange={(e) => setItcFilter(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-black/10">
          <option value="all">All ITC</option>
          <option value="claimable">Claimable</option>
          <option value="at_risk">At risk</option>
          <option value="blocked">Blocked</option>
          <option value="duplicate">Duplicate</option>
          <option value="pending">Pending</option>
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white text-gray-600 focus:outline-none focus:ring-2 focus:ring-black/10" />
        <span className="text-gray-300 text-sm">–</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white text-gray-600 focus:outline-none focus:ring-2 focus:ring-black/10" />
        <button onClick={() => setReviewOnly((v) => !v)}
          className={`inline-flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border transition-colors ${reviewOnly ? "bg-amber-50 border-amber-200 text-amber-700" : "bg-white border-gray-200 text-gray-500 hover:text-gray-900"}`}>
          <AlertTriangle className="w-3.5 h-3.5" /> Needs review
        </button>
      </div>

      <p className="text-xs text-gray-400 mb-3">{filtered.length} of {docs.length} shown</p>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center border border-dashed border-gray-200 rounded-xl py-20 text-center">
          <FileText className="w-10 h-10 text-gray-200 mb-4" />
          <p className="text-sm text-gray-400">{docs.length === 0 ? "Send a bill or invoice on WhatsApp to get started." : "No documents match these filters."}</p>
        </div>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((d) => <DocCard key={d.id} doc={d} onClick={() => setSelected(d)} onDelete={onDeleted} />)}
        </div>
      ) : (
        <DocList docs={filtered} onSelect={setSelected} />
      )}

      {selected && (
        <DetailModal doc={selected} onClose={() => setSelected(null)} onDeleted={onDeleted} onUpdated={onUpdated} />
      )}
    </div>
  )
}

// ── grid card ───────────────────────────────────────────────────────────────
function DocCard({ doc, onClick, onDelete }: { doc: DocRow; onClick: () => void; onDelete: (id: string) => void }) {
  const e = doc.extraction
  const ui = itcUi(e)
  const lowConf = e?.confidence != null && e.confidence < 0.65
  const [confirm, setConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)

  function onXClick(ev: React.MouseEvent) {
    ev.stopPropagation()
    setConfirm(true)
  }

  async function doDelete(ev: React.MouseEvent) {
    ev.stopPropagation()
    setDeleting(true)
    try {
      const res = await fetch(`/api/documents/${doc.id}`, { method: "DELETE" })
      if (res.ok) onDelete(doc.id)
    } catch { /* silent */ } finally { setDeleting(false) }
  }

  function cancelDelete(ev: React.MouseEvent) {
    ev.stopPropagation()
    setConfirm(false)
  }

  return (
    <div className="group relative text-left bg-white border border-gray-200 rounded-xl overflow-hidden hover:border-gray-300 hover:shadow-sm transition-all">
      <button onClick={onClick} className="w-full text-left">
        <div className="relative">
          <Thumb doc={doc} />
          <div className="absolute top-2 left-2 flex gap-1.5">
            <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${ui.cls}`}><ui.Icon className="w-3 h-3" />{ui.label}</span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-gray-900 truncate">{e?.vendor_name ?? doc.original_filename ?? "Document"}</p>
            {e?.document_type && <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 flex-shrink-0">{DOC_TYPE_LABELS[e.document_type] ?? e.document_type}</span>}
          </div>
          <p className="text-xs text-gray-400 mt-0.5 truncate">
            {e?.invoice_number ? `#${e.invoice_number} · ` : ""}{fmtDate(e?.invoice_date ?? null)}
          </p>
          <div className="flex items-center justify-between mt-2">
            <span className="text-sm font-semibold text-gray-900">{money(e?.total_amount)}</span>
            {lowConf && <span className="inline-flex items-center gap-1 text-[11px] text-amber-600"><AlertTriangle className="w-3 h-3" />Low confidence</span>}
          </div>
        </div>
      </button>

      {/* Quick delete — X appears on hover */}
      {!confirm && (
        <button
          onClick={onXClick}
          title="Delete"
          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white/90 border border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Inline confirmation overlay */}
      {confirm && (
        <div
          className="absolute inset-0 bg-white/95 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-4 rounded-xl"
          onClick={(ev) => ev.stopPropagation()}
        >
          <div className="w-9 h-9 rounded-full bg-red-50 flex items-center justify-center">
            <Trash2 className="w-5 h-5 text-red-500" />
          </div>
          <div className="text-center">
            <p className="text-sm font-semibold text-gray-900">Delete this document?</p>
            <p className="text-xs text-gray-400 mt-0.5">This can&apos;t be undone.</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={cancelDelete}
              className="px-3 py-1.5 text-sm rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={doDelete}
              disabled={deleting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-60 transition-colors"
            >
              {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Delete
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── list view ───────────────────────────────────────────────────────────────
function DocList({ docs, onSelect }: { docs: DocRow[]; onSelect: (d: DocRow) => void }) {
  return (
    <div className="rounded-2xl border border-gray-100 shadow-sm bg-white overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-100">
              <th className="px-4 py-3">Vendor</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Invoice</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3 text-right">GST</th>
              <th className="px-4 py-3 text-center">ITC</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {docs.map((d) => {
              const e = d.extraction; const ui = itcUi(e)
              const gst = (e?.cgst_amount ?? 0) + (e?.sgst_amount ?? 0) + (e?.igst_amount ?? 0) + (e?.cess_amount ?? 0)
              return (
                <tr key={d.id} onClick={() => onSelect(d)} className="hover:bg-gray-50/50 cursor-pointer">
                  <td className="px-4 py-3"><p className="font-medium text-gray-900 truncate max-w-[200px]">{e?.vendor_name ?? d.original_filename ?? "Document"}</p>{e?.vendor_gstin && <p className="text-xs text-gray-400 font-mono">{e.vendor_gstin}</p>}</td>
                  <td className="px-4 py-3 text-gray-600">{e?.document_type ? (DOC_TYPE_LABELS[e.document_type] ?? e.document_type) : "—"}</td>
                  <td className="px-4 py-3 text-gray-600">{e?.invoice_number ?? "—"}<span className="text-gray-300"> · {fmtDate(e?.invoice_date ?? null)}</span></td>
                  <td className="px-4 py-3 text-right text-gray-900">{money(e?.total_amount)}</td>
                  <td className="px-4 py-3 text-right text-gray-600">{gst ? money(gst) : "—"}</td>
                  <td className="px-4 py-3 text-center"><span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${ui.cls}`}><ui.Icon className="w-3 h-3" />{ui.label}</span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── verdict options ─────────────────────────────────────────────────────────
const ITC_SCENARIO_OPTIONS = [
  { value: "", label: "— unset —" },
  { value: "claimable_pending_connector", label: "Claimable" },
  { value: "blocked", label: "Blocked (§17(5))" },
  { value: "reverse_charge", label: "Reverse Charge (RCM)" },
  { value: "invalid_gstin", label: "At Risk — Invalid GSTIN" },
  { value: "cancelled_gstin", label: "At Risk — Cancelled GSTIN" },
  { value: "duplicate", label: "Duplicate" },
  { value: "sales_receipt", label: "Sales Receipt" },
  { value: "composition", label: "No Credit (Composition)" },
  { value: "superseded", label: "Superseded" },
]

const BLOCKED_CAT_OPTIONS = [
  { value: "", label: "— unset —" },
  { value: "motor_vehicles", label: "Motor Vehicles" },
  { value: "vessels_aircraft", label: "Vessels & Aircraft" },
  { value: "vehicle_insurance_repair", label: "Vehicle Insurance / Repair" },
  { value: "food_beverage", label: "Food & Beverage" },
  { value: "beauty_wellness", label: "Beauty / Wellness" },
  { value: "health_services", label: "Health Services" },
  { value: "club_fitness_membership", label: "Club / Fitness Membership" },
  { value: "employee_insurance_ltc", label: "Employee Insurance / LTC" },
  { value: "works_contract_immovable", label: "Works Contract (Immovable)" },
  { value: "construction_own_account", label: "Construction (Own Account)" },
  { value: "personal_consumption", label: "Personal Consumption" },
  { value: "lost_stolen_gifts_samples", label: "Lost / Stolen / Gifts / Samples" },
  { value: "composition_tax_paid", label: "Composition Tax Paid" },
  { value: "csr", label: "CSR" },
]

// ── detail modal (view / edit / delete) ─────────────────────────────────────
const EDIT_FIELDS: { key: keyof DocExtraction; label: string; type: "text" | "date" | "number" }[] = [
  { key: "vendor_name", label: "Vendor", type: "text" },
  { key: "vendor_gstin", label: "Vendor GSTIN", type: "text" },
  { key: "invoice_number", label: "Invoice no.", type: "text" },
  { key: "invoice_date", label: "Invoice date", type: "date" },
  { key: "place_of_supply", label: "Place of supply", type: "text" },
  { key: "taxable_amount", label: "Taxable", type: "number" },
  { key: "cgst_amount", label: "CGST", type: "number" },
  { key: "sgst_amount", label: "SGST", type: "number" },
  { key: "igst_amount", label: "IGST", type: "number" },
  { key: "total_amount", label: "Total", type: "number" },
]

function DetailModal({ doc, onClose, onDeleted, onUpdated }: {
  doc: DocRow; onClose: () => void
  onDeleted: (id: string) => void
  onUpdated: (id: string, e: DocExtraction) => void
}) {
  const { url, loading } = useSignedUrl(doc.id)
  const e = doc.extraction
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  function startEdit() {
    const f: Record<string, string> = {}
    for (const { key } of EDIT_FIELDS) { const v = e?.[key]; f[key] = v == null ? "" : String(v) }
    if (e?.document_type) f.document_type = e.document_type
    f.itc_scenario = e?.itc_scenario ?? ""
    f.blocked_category = e?.blocked_category ?? ""
    setForm(f); setEditing(true)
  }

  async function save() {
    setSaving(true); setErr(null)
    try {
      const res = await fetch(`/api/documents/${doc.id}/extract`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
      })
      const body = await res.json()
      if (!res.ok) setErr(body.error ?? "Could not save.")
      else { onUpdated(doc.id, body.extraction as DocExtraction); setEditing(false) }
    } catch { setErr("Network error.") } finally { setSaving(false) }
  }

  async function doDelete() {
    setDeleting(true); setErr(null)
    try {
      const res = await fetch(`/api/documents/${doc.id}`, { method: "DELETE" })
      if (!res.ok) { const b = await res.json(); setErr(b.error ?? "Could not delete."); setDeleting(false) }
      else onDeleted(doc.id)
    } catch { setErr("Network error."); setDeleting(false) }
  }

  const ui = itcUi(e)
  const itcAmt = e?.itc_amount ?? ((e?.cgst_amount ?? 0) + (e?.sgst_amount ?? 0) + (e?.igst_amount ?? 0) + (e?.cess_amount ?? 0))

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col" onClick={(ev) => ev.stopPropagation()}>
        {/* header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div className="flex items-center gap-3 min-w-0">
            <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${ui.cls}`}><ui.Icon className="w-3 h-3" />{ui.label}</span>
            <p className="font-medium text-gray-900 truncate">{e?.vendor_name ?? doc.original_filename ?? "Document"}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2">
          {/* preview */}
          <div className="bg-gray-50 p-4 border-r border-gray-100 min-h-[300px] flex items-center justify-center">
            {loading ? <Loader2 className="w-6 h-6 text-gray-300 animate-spin" />
              : !url ? <p className="text-sm text-gray-400">Preview unavailable</p>
              : doc.mime_type.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt="" className="max-w-full max-h-[70vh] object-contain rounded-lg" />
              ) : doc.mime_type === "application/pdf" ? (
                <iframe src={url} title="" className="w-full rounded-lg border border-gray-200" style={{ height: "70vh" }} />
              ) : (
                <div className="text-center"><FileText className="w-10 h-10 text-gray-300 mx-auto mb-3" /><a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm px-3 py-2 bg-black text-white rounded-lg"><Download className="w-4 h-4" />Open file</a></div>
              )}
          </div>

          {/* fields */}
          <div className="p-6">
            {err && <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"><AlertTriangle className="w-4 h-4 mt-0.5" />{err}</div>}

            {e?.itc_scenario === "blocked" && e?.blocked_category && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                ITC blocked under Section 17(5) — {e.blocked_category.replace(/_/g, " ")}.
              </div>
            )}

            {!editing ? (
              <>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                  <Field label="Type" value={e?.document_type ? (DOC_TYPE_LABELS[e.document_type] ?? e.document_type) : "—"} />
                  <Field label="Direction" value={e?.direction ?? "—"} cap />
                  <Field label="GSTIN" value={e?.vendor_gstin ?? "—"} mono />
                  <Field label="Invoice no." value={e?.invoice_number ?? "—"} />
                  <Field label="Date" value={fmtDate(e?.invoice_date ?? null)} />
                  <Field label="Place of supply" value={e?.place_of_supply ?? "—"} />
                  <Field label="Taxable" value={money(e?.taxable_amount)} />
                  <Field label="CGST / SGST" value={`${money(e?.cgst_amount)} / ${money(e?.sgst_amount)}`} />
                  <Field label="IGST" value={money(e?.igst_amount)} />
                  <Field label="Total" value={money(e?.total_amount)} strong />
                  <Field label="ITC amount" value={itcAmt ? money(itcAmt) : "—"} strong />
                  {e?.confidence != null && <Field label="Confidence" value={`${Math.round(e.confidence * 100)}%`} />}
                </dl>

                {/* line items */}
                {e?.line_items && e.line_items.length > 0 && (
                  <div className="mt-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Line items</p>
                    <div className="rounded-lg border border-gray-200 overflow-hidden">
                      <table className="w-full text-xs">
                        <thead><tr className="text-left text-gray-400 border-b border-gray-100"><th className="px-3 py-2">Description</th><th className="px-3 py-2">HSN</th><th className="px-3 py-2 text-right">Taxable</th><th className="px-3 py-2 text-right">Rate</th></tr></thead>
                        <tbody className="divide-y divide-gray-50">
                          {e.line_items.map((li: LineItem, i) => (
                            <tr key={i}><td className="px-3 py-2 text-gray-700">{li.description ?? "—"}</td><td className="px-3 py-2 text-gray-500 font-mono">{li.hsn_sac ?? "—"}</td><td className="px-3 py-2 text-right text-gray-700">{money(li.taxable_value)}</td><td className="px-3 py-2 text-right text-gray-500">{li.gst_rate != null ? `${li.gst_rate}%` : "—"}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-4">
                {/* Document fields */}
                <div className="grid grid-cols-2 gap-3">
                  {EDIT_FIELDS.map(({ key, label, type }) => (
                    <label key={key} className="text-xs">
                      <span className="text-gray-400">{label}</span>
                      <input type={type} value={form[key] ?? ""} onChange={(ev) => setForm((f) => ({ ...f, [key]: ev.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-black/10" />
                    </label>
                  ))}
                </div>

                {/* Verdict override */}
                <div className="border-t border-gray-100 pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-3">ITC Classification</p>
                  <div className="grid grid-cols-1 gap-3">
                    <label className="text-xs">
                      <span className="text-gray-400">Verdict</span>
                      <select
                        value={form.itc_scenario ?? ""}
                        onChange={(ev) => setForm((f) => ({ ...f, itc_scenario: ev.target.value, blocked_category: ev.target.value !== "blocked" ? "" : f.blocked_category }))}
                        className="mt-1 w-full px-2.5 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-black/10 bg-white"
                      >
                        {ITC_SCENARIO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </label>
                    {form.itc_scenario === "blocked" && (
                      <label className="text-xs">
                        <span className="text-gray-400">Blocked category (§17(5))</span>
                        <select
                          value={form.blocked_category ?? ""}
                          onChange={(ev) => setForm((f) => ({ ...f, blocked_category: ev.target.value }))}
                          className="mt-1 w-full px-2.5 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-black/10 bg-white"
                        >
                          {BLOCKED_CAT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </label>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* footer actions */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-gray-100 bg-gray-50/50">
          <p className="text-xs text-gray-400">{bytes(doc.size_bytes)} · {doc.mime_type.split("/")[1]?.toUpperCase()} · received {fmtDate(doc.created_at)}</p>
          <div className="flex items-center gap-2">
            {editing ? (
              <>
                <button onClick={() => setEditing(false)} className="text-sm px-3 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100">Cancel</button>
                <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-60">{saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}Save</button>
              </>
            ) : (
              <>
                {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100"><Download className="w-3.5 h-3.5" />Download</a>}
                <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg text-red-600 hover:bg-red-50"><Trash2 className="w-3.5 h-3.5" />Delete</button>
                <button onClick={startEdit} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg bg-black text-white hover:bg-gray-800"><Pencil className="w-3.5 h-3.5" />Edit</button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* delete confirmation */}
      {confirmDelete && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/40 p-4" onClick={(ev) => { ev.stopPropagation(); setConfirmDelete(false) }}>
          <div className="bg-white rounded-2xl max-w-md w-full p-6" onClick={(ev) => ev.stopPropagation()}>
            <div className="flex items-center gap-3 mb-3"><div className="w-9 h-9 rounded-lg bg-red-50 flex items-center justify-center"><Trash2 className="w-5 h-5 text-red-600" /></div><p className="font-semibold text-gray-900">Delete this document?</p></div>
            <p className="text-sm text-gray-500 leading-relaxed mb-5">
              {itcAmt > 0
                ? <>This bill carries <span className="font-semibold text-gray-700">{money(itcAmt)}</span> of Input Tax Credit for {monthLabel(e?.invoice_date ?? null)}. Deleting removes it from your records and ITC tracking.</>
                : <>This removes the document from your dashboard. The extracted record is kept for audit.</>}
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(false)} className="text-sm px-4 py-2 rounded-lg text-gray-600 hover:bg-gray-100">Cancel</button>
              <button onClick={doDelete} disabled={deleting} className="inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-60">{deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Field({ label, value, mono, strong, cap }: { label: string; value: string; mono?: boolean; strong?: boolean; cap?: boolean }) {
  return (
    <div className="contents">
      <dt className="text-gray-400">{label}</dt>
      <dd className={`text-right ${mono ? "font-mono text-xs" : ""} ${strong ? "font-semibold text-gray-900" : "text-gray-700"} ${cap ? "capitalize" : ""}`}>{value}</dd>
    </div>
  )
}
