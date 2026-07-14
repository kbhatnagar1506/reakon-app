"use client"

import { useEffect, useMemo, useState, useCallback } from "react"
import {
  Loader2, FileText, Download, Search, LayoutGrid, List as ListIcon,
  X, Pencil, Trash2, AlertTriangle, CheckCircle2, Copy, ShieldAlert, ShieldCheck,
  Clock, Ban, ArrowLeftRight, Files, ShieldX,
} from "lucide-react"
import type { DocRow, DocExtraction, LineItem } from "@/lib/documents"
import { CARD_SHADOW as KIT_CARD_SHADOW, Reveal, StatTile, CountUp } from "@/app/dashboard/_components/ui"
import UploadPanel from "./UploadPanel"

// ── label maps ───────────────────────────────────────────────────────────────
const DOC_TYPE_LABELS: Record<string, string> = {
  tax_invoice: "Tax Invoice", bill_of_supply: "Bill of Supply",
  credit_note: "Credit Note", debit_note: "Debit Note",
  receipt: "Receipt", utility_bill: "Utility Bill", other: "Document",
}

const DOC_TYPE_SHORT: Record<string, string> = {
  tax_invoice: "Tax Invoice", bill_of_supply: "Bill of Supply",
  credit_note: "Credit Note", debit_note: "Debit Note",
  receipt: "Receipt", utility_bill: "Utility", other: "Document",
}

const BLOCKED_CAT_SHORT: Record<string, string> = {
  motor_vehicles: "motor vehicles", vessels_aircraft: "vessels",
  vehicle_insurance_repair: "vehicle insur.", food_beverage: "food & bev",
  beauty_wellness: "beauty/wellness", health_services: "health services",
  club_fitness_membership: "club/fitness", employee_insurance_ltc: "employee insur.",
  works_contract_immovable: "works contract", construction_own_account: "construction",
  personal_consumption: "personal use", lost_stolen_gifts_samples: "lost/gifts",
  composition_tax_paid: "composition", csr: "CSR",
}

// ── ITC chip ─────────────────────────────────────────────────────────────────
type ItcUi = { label: string; cls: string; Icon: typeof ShieldCheck }

function itcUi(e: DocExtraction | null): ItcUi {
  const s = e?.itc_scenario ?? (e?.status === "done" ? "pending" : null)
  const lowConf = (e?.confidence != null && e.confidence < 0.65) || e?.needs_review || e?.flagged_for_review

  switch (s) {
    case "blocked": {
      const cat = e?.blocked_category
        ? (BLOCKED_CAT_SHORT[e.blocked_category] ?? e.blocked_category.replace(/_/g, " "))
        : null
      return {
        label: cat ? `Blocked · ${cat}, §17(5)` : "Blocked · §17(5)",
        cls: "bg-red-50/95 text-red-700 border-red-200",
        Icon: Ban,
      }
    }
    case "claimable_pending_connector":
      return { label: "Claimable", cls: "bg-emerald-50/95 text-emerald-700 border-emerald-200", Icon: ShieldCheck }
    case "reverse_charge":
      return { label: "RCM", cls: "bg-indigo-50/95 text-indigo-700 border-indigo-200", Icon: ArrowLeftRight }
    case "invalid_gstin":
    case "cancelled_gstin":
      return { label: "Needs review", cls: "bg-amber-50/95 text-amber-700 border-amber-200", Icon: ShieldAlert }
    case "duplicate":
      return { label: "Duplicate", cls: "bg-gray-50/95 text-gray-500 border-gray-200", Icon: Copy }
    case "sales_receipt":
      return { label: "Sales", cls: "bg-slate-50/95 text-slate-600 border-slate-200", Icon: ArrowLeftRight }
    case "composition":
      return { label: "No credit", cls: "bg-gray-50/95 text-gray-500 border-gray-200", Icon: Ban }
    case "superseded":
      return { label: "Superseded", cls: "bg-gray-50/95 text-gray-400 border-gray-200", Icon: X }
    default:
      if (lowConf)
        return { label: "Needs review", cls: "bg-amber-50/95 text-amber-700 border-amber-200", Icon: AlertTriangle }
      return { label: "Pending", cls: "bg-amber-50/95 text-amber-600 border-amber-200", Icon: Clock }
  }
}

// ── ITC verdict (money row right element) ────────────────────────────────────
type Verdict = { amt: number; label: string; amtCls: string; lblCls: string }

function itcVerdict(e: DocExtraction | null): Verdict {
  const rawAmt = e?.itc_amount ?? ((e?.cgst_amount ?? 0) + (e?.sgst_amount ?? 0) + (e?.igst_amount ?? 0) + (e?.cess_amount ?? 0))
  switch (e?.itc_scenario) {
    case "blocked":
      return { amt: 0, label: "blocked", amtCls: "text-red-600", lblCls: "text-red-400" }
    case "claimable_pending_connector":
      return { amt: rawAmt, label: "claimable", amtCls: "text-emerald-600", lblCls: "text-emerald-500" }
    case "invalid_gstin": case "cancelled_gstin":
      return { amt: rawAmt, label: "at risk", amtCls: "text-amber-600", lblCls: "text-amber-400" }
    case "reverse_charge":
      return { amt: rawAmt, label: "RCM", amtCls: "text-indigo-600", lblCls: "text-indigo-400" }
    case "duplicate": case "superseded": case "composition": case "sales_receipt":
      return { amt: 0, label: e!.itc_scenario.replace(/_/g, " "), amtCls: "text-gray-400", lblCls: "text-gray-400" }
    default:
      return { amt: rawAmt, label: "pending", amtCls: "text-amber-600", lblCls: "text-amber-400" }
  }
}

// ── filter buckets ────────────────────────────────────────────────────────────
const ITC_FILTERS: Record<string, (e: DocExtraction | null) => boolean> = {
  claimable:  (e) => e?.itc_scenario === "claimable_pending_connector",
  at_risk:    (e) => e?.itc_scenario === "invalid_gstin" || e?.itc_scenario === "cancelled_gstin",
  blocked:    (e) => e?.itc_scenario === "blocked",
  duplicate:  (e) => e?.itc_scenario === "duplicate",
  pending:    (e) => !e?.itc_scenario && e?.status === "done",
}

// ── formatters ────────────────────────────────────────────────────────────────
const money = (n: number | null | undefined) =>
  n == null ? "—" : `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtDate = (iso: string | null) =>
  !iso ? "—" : new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" })
const monthLabel = (iso: string | null) =>
  !iso ? "this period" : new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "long", year: "numeric" })
function bytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

// Parse dd/mm/yyyy → yyyy-mm-dd for filtering
function parseIndianDate(s: string): string {
  const parts = s.trim().split("/")
  if (parts.length !== 3) return ""
  const [d, m, y] = parts
  if (!d || !m || !y || y.length !== 4) return ""
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`
}

// ── signed-URL hook ───────────────────────────────────────────────────────────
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

// Card shadows — canonical Reakon kit tokens (resting → hover-lift).
const CARD_SHADOW = "0 1px 3px rgba(16,24,40,0.04), 0 8px 24px -12px rgba(16,24,40,0.10)"
const CARD_SHADOW_HOVER = "0 4px 14px rgba(16,24,40,0.07), 0 20px 40px -14px rgba(16,24,40,0.18)"

// ── main ──────────────────────────────────────────────────────────────────────
type View = "grid" | "list"

export default function DocumentsView({ initialDocs, demo = false }: { initialDocs: DocRow[]; demo?: boolean }) {
  const [docs, setDocs] = useState<DocRow[]>(initialDocs)
  const [view, setView] = useState<View>(initialDocs.length > 12 ? "list" : "grid")
  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState("all")
  const [itcFilter, setItcFilter] = useState("all")
  const [reviewOnly, setReviewOnly] = useState(false)
  const [fromDisplay, setFromDisplay] = useState("")
  const [toDisplay, setToDisplay] = useState("")
  const [selected, setSelected] = useState<DocRow | null>(null)

  // Stat strip — totals across all docs. Duplicates (same bill forwarded twice)
  // are a re-send, not a distinct bill: they're excluded from the invoiced total
  // and surfaced as a separate sub-count, so this matches Reconcile's totalBills
  // (which also dedups duplicates out of its denominator).
  const stats = useMemo(() => {
    let invoiced = 0, claimable = 0, blocked = 0, duplicates = 0
    for (const d of docs) {
      const e = d.extraction
      if (e?.itc_scenario === "duplicate") { duplicates++; continue }
      invoiced += e?.total_amount ?? 0
      if (e?.itc_scenario === "claimable_pending_connector") {
        claimable += e?.itc_amount ?? ((e?.cgst_amount ?? 0) + (e?.sgst_amount ?? 0) + (e?.igst_amount ?? 0) + (e?.cess_amount ?? 0))
      }
      if (e?.itc_scenario === "blocked") blocked++
    }
    return { invoiced, claimable, blocked, duplicates }
  }, [docs])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const fromISO = parseIndianDate(fromDisplay)
    const toISO = parseIndianDate(toDisplay)
    return docs.filter((d) => {
      const e = d.extraction
      if (typeFilter !== "all" && e?.document_type !== typeFilter) return false
      if (itcFilter !== "all" && !ITC_FILTERS[itcFilter]?.(e)) return false
      if (reviewOnly && !(e?.needs_review || e?.flagged_for_review)) return false
      const dt = e?.invoice_date ?? d.created_at.slice(0, 10)
      if (fromISO && dt < fromISO) return false
      if (toISO && dt > toISO) return false
      if (q) {
        const hay = `${e?.vendor_name ?? ""} ${e?.vendor_gstin ?? ""} ${e?.invoice_number ?? ""} ${d.original_filename ?? ""}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [docs, search, typeFilter, itcFilter, reviewOnly, fromDisplay, toDisplay])

  const onDeleted = useCallback((id: string) => {
    setDocs((prev) => prev.filter((d) => d.id !== id))
    setSelected(null)
  }, [])
  const onUpdated = useCallback((id: string, ext: DocExtraction) => {
    setDocs((prev) => prev.map((d) => d.id === id ? { ...d, extraction: ext } : d))
    setSelected((s) => s && s.id === id ? { ...s, extraction: ext } : s)
  }, [])

  const inputCls = "h-9 text-sm border border-gray-200 rounded-lg px-3 bg-white text-gray-700 placeholder:text-gray-300 transition-colors hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-black/10 focus:border-gray-300"
  const filtersActive = search.trim() !== "" || typeFilter !== "all" || itcFilter !== "all" || reviewOnly || fromDisplay !== "" || toDisplay !== ""

  return (
    <div>
      {/* Page title + subtitle */}
      <Reveal>
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-gray-900">Documents</h1>
          <p className="mt-1 text-sm text-gray-500">
            {docs.length === 0
              ? "Every bill you forward on WhatsApp or upload here lands extracted and classified."
              : <>Every bill you forward on WhatsApp or upload here, extracted and classified · <span className="tabular-nums">{docs.length}</span> on file{stats.duplicates > 0 && <span className="tabular-nums"> · {stats.duplicates} duplicate{stats.duplicates !== 1 ? "s" : ""}</span>}</>}
          </p>
        </div>
      </Reveal>

      {/* Hero — claimable credit captured across these documents */}
      <Reveal delay={60}>
        <section
          className="relative overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-white px-7 py-6"
          style={{ boxShadow: KIT_CARD_SHADOW }}
        >
          <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" aria-hidden="true" />
          <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="relative mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-100 ring-1 ring-emerald-200/60">
                <span className="pulse-ring absolute inset-0 rounded-2xl bg-emerald-400/30" aria-hidden="true" />
                <ShieldCheck className="relative h-6 w-6 text-emerald-600" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Credit captured here</h2>
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                </div>
                <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-4xl">
                  <CountUp value={stats.claimable} />
                  <span className="ml-1.5 text-base font-normal text-gray-500">claimable</span>
                </p>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                  across {money(stats.invoiced)} invoiced on these documents{stats.blocked > 0 ? <> · <span className="font-medium text-amber-700">{stats.blocked} blocked under §17(5)</span></> : ""}.
                </p>
              </div>
            </div>
            {/* View toggle, top-right */}
            <div className="inline-flex flex-shrink-0 self-start rounded-lg border border-gray-200 bg-white/80 p-0.5 backdrop-blur-sm">
              <button
                onClick={() => setView("grid")}
                title="Grid view"
                className={`flex items-center justify-center rounded-md p-1.5 transition-all ${view === "grid" ? "bg-gray-900 text-white shadow-sm" : "text-gray-400 hover:text-gray-700"}`}
              ><LayoutGrid className="h-4 w-4" /></button>
              <button
                onClick={() => setView("list")}
                title="List view"
                className={`flex items-center justify-center rounded-md p-1.5 transition-all ${view === "list" ? "bg-gray-900 text-white shadow-sm" : "text-gray-400 hover:text-gray-700"}`}
              ><ListIcon className="h-4 w-4" /></button>
            </div>
          </div>
        </section>
      </Reveal>

      {/* Universal uploader — drag-drop bills or bulk-import a purchase register */}
      <Reveal delay={90}>
        <UploadPanel demo={demo} />
      </Reveal>

      {/* Stat strip — metric tiles */}
      <Reveal delay={120}>
        <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile label="Documents" value={<CountUp value={docs.length} format={(n) => String(Math.round(n))} />} icon={Files} sub={stats.duplicates > 0 ? `${stats.duplicates} duplicate${stats.duplicates !== 1 ? "s" : ""} excluded` : "all on file"} />
          <StatTile label="Invoiced" value={<CountUp value={stats.invoiced} />} icon={FileText} sub="total billed to you" />
          <StatTile label="Claimable" value={<CountUp value={stats.claimable} />} tone="emerald" icon={ShieldCheck} sub="input tax credit" />
          <StatTile label="Blocked" value={<CountUp value={stats.blocked} format={(n) => String(Math.round(n))} />} tone={stats.blocked > 0 ? "amber" : "gray"} icon={ShieldX} sub="under §17(5)" />
        </div>
      </Reveal>

      {/* Filter bar — floating card, uniform control heights */}
      <Reveal delay={180}>
        <div
          className="mt-6 rounded-2xl border border-gray-100 bg-white px-4 py-3"
          style={{ boxShadow: CARD_SHADOW }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Vendor, GSTIN, invoice no…"
                className={`w-full pl-9 pr-3 ${inputCls}`}
              />
            </div>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={inputCls}>
              <option value="all">All types</option>
              {Object.entries(DOC_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select value={itcFilter} onChange={(e) => setItcFilter(e.target.value)} className={inputCls}>
              <option value="all">All ITC</option>
              <option value="claimable">Claimable</option>
              <option value="at_risk">At risk</option>
              <option value="blocked">Blocked</option>
              <option value="duplicate">Duplicate</option>
              <option value="pending">Pending</option>
            </select>
            <input
              type="text"
              value={fromDisplay}
              onChange={(e) => setFromDisplay(e.target.value)}
              placeholder="dd/mm/yyyy"
              maxLength={10}
              className={`flex-1 min-w-[118px] sm:flex-none sm:w-[118px] ${inputCls}`}
            />
            <span className="text-gray-300 text-sm">–</span>
            <input
              type="text"
              value={toDisplay}
              onChange={(e) => setToDisplay(e.target.value)}
              placeholder="dd/mm/yyyy"
              maxLength={10}
              className={`flex-1 min-w-[118px] sm:flex-none sm:w-[118px] ${inputCls}`}
            />
            <button
              onClick={() => setReviewOnly((v) => !v)}
              className={`inline-flex h-9 items-center gap-1.5 text-sm font-medium px-3 rounded-lg border transition-all ${
                reviewOnly ? "bg-amber-50 border-amber-200 text-amber-700" : "bg-white border-gray-200 text-gray-500 hover:border-gray-300 hover:text-gray-900"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Needs review
            </button>
          </div>
        </div>
      </Reveal>

      <Reveal delay={220}>
        <p className="mt-3 mb-3 px-1 text-xs text-gray-400 tabular-nums">
          {filtersActive
            ? <>Showing <span className="font-medium text-gray-600">{filtered.length}</span> of {docs.length}</>
            : <>{filtered.length} document{filtered.length !== 1 ? "s" : ""}</>}
        </p>
      </Reveal>

      {filtered.length === 0 ? (
        <Reveal delay={260}>
          <div
            className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white py-20 text-center"
            style={{ boxShadow: CARD_SHADOW }}
          >
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-50">
              <FileText className="w-6 h-6 text-gray-300" />
            </div>
            <p className="text-sm font-medium text-gray-500">{docs.length === 0 ? "No documents yet" : "Nothing matches these filters"}</p>
            <p className="mt-1 text-sm text-gray-400">{docs.length === 0 ? "Send a bill or invoice on WhatsApp to get started." : "Try clearing a filter or widening the date range."}</p>
          </div>
        </Reveal>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((d, i) => (
            <Reveal key={d.id} delay={Math.min(i * 60, 480)}>
              <DocCard doc={d} demo={demo} onClick={() => setSelected(d)} onDelete={onDeleted} />
            </Reveal>
          ))}
        </div>
      ) : (
        <Reveal delay={260}>
          <DocList docs={filtered} onSelect={setSelected} />
        </Reveal>
      )}

      {selected && (
        <DetailModal doc={selected} demo={demo} onClose={() => setSelected(null)} onDeleted={onDeleted} onUpdated={onUpdated} />
      )}
    </div>
  )
}

// ── grid card ─────────────────────────────────────────────────────────────────
function DocCard({ doc, onClick, onDelete, demo = false }: { doc: DocRow; onClick: () => void; onDelete: (id: string) => void; demo?: boolean }) {
  const e = doc.extraction
  const ui = itcUi(e)
  const verdict = itcVerdict(e)
  const [confirm, setConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [hovered, setHovered] = useState(false)
  const { url, loading } = useSignedUrl(demo ? null : doc.id)

  function onXClick(ev: React.MouseEvent) { ev.stopPropagation(); setConfirm(true) }
  async function doDelete(ev: React.MouseEvent) {
    ev.stopPropagation(); setDeleting(true)
    try {
      const res = await fetch(`/api/documents/${doc.id}`, { method: "DELETE" })
      if (res.ok) onDelete(doc.id)
    } catch { /* silent */ } finally { setDeleting(false) }
  }
  function cancelDelete(ev: React.MouseEvent) { ev.stopPropagation(); setConfirm(false) }

  const isImage = url && doc.mime_type.startsWith("image/")
  const aiRef = `Document ${e?.vendor_name ?? doc.original_filename ?? "unnamed"}${e?.vendor_gstin ? ` (${e.vendor_gstin})` : ""} — ${DOC_TYPE_SHORT[e?.document_type ?? ""] ?? "document"}${e?.invoice_number ? `, invoice ${e.invoice_number}` : ""}, total ${money(e?.total_amount)}, ${verdict.label} ${money(verdict.amt)}`

  return (
    <div
      className="group relative rounded-2xl overflow-hidden bg-white border border-gray-100 transition-all duration-200"
      style={{
        boxShadow: hovered ? CARD_SHADOW_HOVER : CARD_SHADOW,
        transform: hovered ? "translateY(-2px)" : "translateY(0)",
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      data-ai-ref={aiRef}
      title="Click card edge to reference in Reakon AI"
    >
      <button onClick={onClick} className="w-full text-left cursor-pointer">
        {/* Thumbnail — fixed 4:3 aspect ratio */}
        <div className="relative overflow-hidden bg-gray-50" style={{ paddingTop: "75%" }}>
          <div className="absolute inset-0">
            {loading ? (
              <div className="flex items-center justify-center w-full h-full">
                <Loader2 className="w-5 h-5 text-gray-200 animate-spin" />
              </div>
            ) : isImage ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                <div
                  className="absolute inset-0"
                  style={{ background: "linear-gradient(to bottom, transparent 45%, rgba(0,0,0,0.22) 100%)" }}
                />
              </>
            ) : (
              <div className="flex flex-col items-center justify-center w-full h-full gap-2.5">
                <div className="w-12 h-12 rounded-xl bg-white shadow-sm border border-gray-100 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                  <FileText className="w-6 h-6 text-gray-300" />
                </div>
                <span className="text-xs text-gray-300 font-medium">
                  {doc.mime_type === "application/pdf" ? "PDF" : "Extracted"}
                </span>
              </div>
            )}

            {/* Status chip — top-left */}
            <div className="absolute top-2.5 left-2.5 z-10">
              <span className={`inline-flex items-center gap-1 text-[11px] font-medium pl-1.5 pr-2 py-0.5 rounded-full border backdrop-blur-sm ${ui.cls}`}>
                <ui.Icon className="w-3 h-3 flex-shrink-0" />
                <span className="truncate max-w-[160px]">{ui.label}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Vendor + meta */}
        <div className="px-4 pt-3">
          <p className="text-sm font-semibold text-gray-900 truncate leading-tight">
            {e?.vendor_name ?? doc.original_filename ?? "Document"}
          </p>
          <p className="text-xs text-gray-400 mt-0.5 truncate">
            {DOC_TYPE_SHORT[e?.document_type ?? ""] ?? "Document"}
            {e?.invoice_number ? ` · #${e.invoice_number}` : ""}
            {` · ${fmtDate(e?.invoice_date ?? null)}`}
          </p>
        </div>

        {/* Money row — invoice total left, ITC verdict right (the loud element) */}
        <div className="px-4 pt-2.5 pb-3.5 mt-2 border-t border-gray-50 flex items-center justify-between">
          <div>
            <p className="text-[10px] text-gray-400 uppercase tracking-wide leading-none mb-1">Invoice</p>
            <p className="text-sm font-semibold text-gray-600 tabular-nums">{money(e?.total_amount)}</p>
          </div>
          <div className="text-right">
            <p className={`text-[10px] uppercase tracking-wide font-semibold leading-none mb-1 ${verdict.lblCls}`}>{verdict.label}</p>
            <p className={`text-sm font-bold tabular-nums ${verdict.amtCls}`}>{money(verdict.amt)}</p>
          </div>
        </div>
      </button>

      {/* Quick delete — X on hover */}
      {!demo && !confirm && (
        <button
          onClick={onXClick}
          title="Delete"
          className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-white/90 border border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Delete confirmation overlay */}
      {confirm && (
        <div
          className="absolute inset-0 bg-white/95 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-4 rounded-2xl z-20"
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
            <button onClick={cancelDelete} className="px-3 py-1.5 text-sm rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
            <button onClick={doDelete} disabled={deleting} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-60 transition-colors">
              {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Delete
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── list view ─────────────────────────────────────────────────────────────────
function DocList({ docs, onSelect }: { docs: DocRow[]; onSelect: (d: DocRow) => void }) {
  return (
    <div className="rounded-2xl overflow-hidden bg-white border border-gray-100" style={{ boxShadow: CARD_SHADOW }}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-100 bg-gray-50/50">
              <th className="px-4 py-3 font-medium">Vendor</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Invoice</th>
              <th className="px-4 py-3 text-right tabular-nums font-medium">Total</th>
              <th className="px-4 py-3 text-right tabular-nums font-medium">GST</th>
              <th className="px-4 py-3 text-center font-medium">ITC</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {docs.map((d) => {
              const e = d.extraction
              const ui = itcUi(e)
              const verdict = itcVerdict(e)
              const gst = (e?.cgst_amount ?? 0) + (e?.sgst_amount ?? 0) + (e?.igst_amount ?? 0) + (e?.cess_amount ?? 0)
              const aiRef = `Document ${e?.vendor_name ?? d.original_filename ?? "unnamed"}${e?.vendor_gstin ? ` (${e.vendor_gstin})` : ""} — ${e?.document_type ? (DOC_TYPE_SHORT[e.document_type] ?? e.document_type) : "document"}${e?.invoice_number ? `, invoice ${e.invoice_number}` : ""}, total ${money(e?.total_amount)}, ${verdict.label} ${money(verdict.amt)}`
              return (
                <tr key={d.id} onClick={() => onSelect(d)} className="hover:bg-gray-50/60 cursor-pointer transition-colors" data-ai-ref={aiRef} title="Click to reference in Reakon AI">
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900 truncate max-w-[200px]">{e?.vendor_name ?? d.original_filename ?? "Document"}</p>
                    {e?.vendor_gstin && <p className="text-xs text-gray-400 font-mono tabular-nums">{e.vendor_gstin}</p>}
                  </td>
                  <td className="px-4 py-3 text-gray-500">{e?.document_type ? (DOC_TYPE_SHORT[e.document_type] ?? e.document_type) : "—"}</td>
                  <td className="px-4 py-3 text-gray-600 tabular-nums">
                    {e?.invoice_number ? <span className="font-mono">{e.invoice_number}</span> : "—"}
                    <span className="text-gray-300"> · {fmtDate(e?.invoice_date ?? null)}</span>
                  </td>
                  <td className="px-4 py-3 text-right text-gray-900 font-semibold tabular-nums">{money(e?.total_amount)}</td>
                  <td className="px-4 py-3 text-right text-gray-500 tabular-nums">{gst ? money(gst) : "—"}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${ui.cls}`}>
                        <ui.Icon className="w-3 h-3" />{ui.label.split(" · ")[0]}
                      </span>
                      {verdict.amt > 0 && (
                        <span className={`text-xs tabular-nums font-semibold ${verdict.amtCls}`}>{money(verdict.amt)}</span>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── verdict / edit options ────────────────────────────────────────────────────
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

// ── detail modal ──────────────────────────────────────────────────────────────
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

function DetailModal({ doc, onClose, onDeleted, onUpdated, demo = false }: {
  doc: DocRow; onClose: () => void
  onDeleted: (id: string) => void
  onUpdated: (id: string, e: DocExtraction) => void
  demo?: boolean
}) {
  const { url, loading } = useSignedUrl(demo ? null : doc.id)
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <div className="reveal bg-white rounded-none sm:rounded-3xl w-full max-w-4xl h-full sm:h-auto max-h-screen sm:max-h-[90vh] overflow-hidden flex flex-col border border-gray-100" style={{ boxShadow: "0 1px 3px rgba(16,24,40,0.05), 0 24px 60px -16px rgba(16,24,40,0.30)" }} onClick={(ev) => ev.stopPropagation()}>
        {/* header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div className="flex items-center gap-3 min-w-0">
            <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${ui.cls}`}><ui.Icon className="w-3 h-3" />{ui.label}</span>
            <p className="font-semibold text-gray-900 truncate">{e?.vendor_name ?? doc.original_filename ?? "Document"}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100 transition-colors"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2">
          {/* preview */}
          <div className="bg-gray-50 p-4 border-b lg:border-b-0 lg:border-r border-gray-100 min-h-[240px] sm:min-h-[300px] flex items-center justify-center">
            {loading ? <Loader2 className="w-6 h-6 text-gray-300 animate-spin" />
              : demo ? (
                <div className="text-center">
                  <div className="w-14 h-14 rounded-2xl bg-white shadow-sm border border-gray-100 flex items-center justify-center mx-auto mb-3">
                    <FileText className="w-7 h-7 text-gray-300" />
                  </div>
                  <p className="text-sm text-gray-500 font-medium">{DOC_TYPE_SHORT[e?.document_type ?? ""] ?? "Document"}</p>
                  <p className="text-xs text-gray-400 mt-0.5">Sample document · preview hidden in demo</p>
                </div>
              )
              : !url ? <p className="text-sm text-gray-400">Preview unavailable</p>
              : doc.mime_type.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt="" className="max-w-full max-h-[70vh] object-contain rounded-lg" />
              ) : doc.mime_type === "application/pdf" ? (
                <iframe src={url} title="" className="w-full rounded-lg border border-gray-200" style={{ height: "70vh" }} />
              ) : (
                <div className="text-center">
                  <FileText className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                  <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800 transition-all">
                    <Download className="w-4 h-4" />Open file
                  </a>
                </div>
              )}
          </div>

          {/* fields */}
          <div className="p-6">
            {err && <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"><AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />{err}</div>}

            {e?.itc_scenario === "blocked" && e?.blocked_category && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                ITC blocked under §17(5) — {e.blocked_category.replace(/_/g, " ")}.
              </div>
            )}

            {!editing ? (
              <>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                  <Field label="Type" value={e?.document_type ? (DOC_TYPE_LABELS[e.document_type] ?? e.document_type) : "—"} />
                  <Field label="Direction" value={e?.direction ?? "—"} cap />
                  <Field label="GSTIN" value={e?.vendor_gstin ?? "—"} mono />
                  <Field label="Invoice no." value={e?.invoice_number ?? "—"} mono />
                  <Field label="Date" value={fmtDate(e?.invoice_date ?? null)} />
                  <Field label="Place of supply" value={e?.place_of_supply ?? "—"} />
                  <Field label="Taxable" value={money(e?.taxable_amount)} />
                  <Field label="CGST / SGST" value={`${money(e?.cgst_amount)} / ${money(e?.sgst_amount)}`} />
                  <Field label="IGST" value={money(e?.igst_amount)} />
                  <Field label="Total" value={money(e?.total_amount)} strong />
                  <Field label="ITC amount" value={itcAmt ? money(itcAmt) : "—"} strong />
                  {e?.confidence != null && <Field label="Confidence" value={`${Math.round(e.confidence * 100)}%`} />}
                </dl>

                {e?.line_items && e.line_items.length > 0 && (
                  <div className="mt-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Line items</p>
                    <div className="rounded-lg border border-gray-200 overflow-hidden">
                      <table className="w-full text-xs">
                        <thead><tr className="text-left text-gray-400 border-b border-gray-100"><th className="px-3 py-2">Description</th><th className="px-3 py-2">HSN</th><th className="px-3 py-2 text-right">Taxable</th><th className="px-3 py-2 text-right">Rate</th></tr></thead>
                        <tbody className="divide-y divide-gray-50">
                          {e.line_items.map((li: LineItem, i) => (
                            <tr key={i}>
                              <td className="px-3 py-2 text-gray-700">{li.description ?? "—"}</td>
                              <td className="px-3 py-2 text-gray-500 font-mono tabular-nums">{li.hsn_sac ?? "—"}</td>
                              <td className="px-3 py-2 text-right text-gray-700 tabular-nums">{money(li.taxable_value)}</td>
                              <td className="px-3 py-2 text-right text-gray-500 tabular-nums">{li.gst_rate != null ? `${li.gst_rate}%` : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {EDIT_FIELDS.map(({ key, label, type }) => (
                    <label key={key} className="text-xs">
                      <span className="text-gray-400">{label}</span>
                      <input type={type} value={form[key] ?? ""} onChange={(ev) => setForm((f) => ({ ...f, [key]: ev.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-black/10" />
                    </label>
                  ))}
                </div>

                <div className="border-t border-gray-100 pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-3">ITC classification</p>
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

        {/* footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-gray-100 bg-gray-50/50">
          <p className="text-xs text-gray-400 tabular-nums">{bytes(doc.size_bytes)} · {doc.mime_type.split("/")[1]?.toUpperCase()} · received {fmtDate(doc.created_at)}</p>
          <div className="flex items-center gap-2">
            {demo ? (
              <button onClick={onClose} className="text-sm px-3 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors">Close</button>
            ) : editing ? (
              <>
                <button onClick={() => setEditing(false)} className="text-sm px-3 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors">Cancel</button>
                <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 text-sm px-3.5 py-1.5 rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-60 transition-all">
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}Save
                </button>
              </>
            ) : (
              <>
                {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"><Download className="w-3.5 h-3.5" />Download</a>}
                <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg text-red-600 hover:bg-red-50 transition-colors"><Trash2 className="w-3.5 h-3.5" />Delete</button>
                <button onClick={startEdit} className="inline-flex items-center gap-1.5 text-sm px-3.5 py-1.5 rounded-lg bg-gray-900 text-white hover:bg-gray-800 transition-all"><Pencil className="w-3.5 h-3.5" />Edit</button>
              </>
            )}
          </div>
        </div>
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-gray-900/40 backdrop-blur-sm p-4" onClick={(ev) => { ev.stopPropagation(); setConfirmDelete(false) }}>
          <div className="reveal bg-white rounded-2xl max-w-md w-full p-6 border border-gray-100" style={{ boxShadow: "0 1px 3px rgba(16,24,40,0.05), 0 24px 60px -16px rgba(16,24,40,0.30)" }} onClick={(ev) => ev.stopPropagation()}>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-9 h-9 rounded-xl bg-red-50 flex items-center justify-center"><Trash2 className="w-5 h-5 text-red-600" /></div>
              <p className="font-semibold text-gray-900">Delete this document?</p>
            </div>
            <p className="text-sm text-gray-500 leading-relaxed mb-5">
              {itcAmt > 0
                ? <>This bill carries <span className="font-semibold text-gray-700 tabular-nums">{money(itcAmt)}</span> of Input Tax Credit for {monthLabel(e?.invoice_date ?? null)}. Deleting removes it from your records and ITC tracking.</>
                : <>This removes the document from your dashboard. The extracted record is kept for audit.</>}
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(false)} className="text-sm px-4 py-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors">Cancel</button>
              <button onClick={doDelete} disabled={deleting} className="inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-60 transition-all">
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}Delete
              </button>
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
      <dd className={`text-right ${mono ? "font-mono text-xs tabular-nums" : ""} ${strong ? "font-semibold text-gray-900" : "text-gray-700"} ${cap ? "capitalize" : ""}`}>{value}</dd>
    </div>
  )
}
