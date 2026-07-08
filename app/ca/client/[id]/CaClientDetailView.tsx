"use client"

// A CA's workspace for ONE client — their full GST picture as an actual spreadsheet:
// row-number gutter, column letters, gridlines, blank filler rows, and worksheet tabs
// (Reconciliation / Deadlines / IMS / 2B Register) along the bottom, Excel-style.
// Data: lib/ca/portal getCaClientDetail (real, auth-gated) or the demo set.

import { useMemo, useState } from "react"
import { ArrowLeft, Search, Download, AlertTriangle, Clock, ShieldCheck, Inbox, GitCompareArrows, X } from "lucide-react"
import Link from "next/link"
import type { CaClientDetail, CaClientInvoiceRow, CaDeadlineRow, CaImsRow, CaRegisterRow } from "@/lib/ca/portal"
import AssistantDock from "@/app/_components/AssistantDock"

function inr(n: number | null | undefined): string { return "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN") }
function inrC(n: number): string {
  if (Math.abs(n) >= 1e7) return "₹" + (n / 1e7).toFixed(2).replace(/\.00$/, "") + "Cr"
  if (Math.abs(n) >= 1e5) return "₹" + (n / 1e5).toFixed(2).replace(/\.00$/, "") + "L"
  if (Math.abs(n) >= 1e3) return "₹" + (n / 1e3).toFixed(0) + "k"
  return "₹" + Math.round(n)
}
function daysText(d: number): string { if (d < 0) return `${Math.abs(d)}d overdue`; if (d === 0) return "today"; if (d === 1) return "tomorrow"; if (d > 300) return "—"; return `in ${d}d` }
function daysTone(d: number): string { if (d < 0) return "text-red-700 font-semibold"; if (d <= 3) return "text-red-600"; if (d <= 7) return "text-amber-600"; return "text-gray-500" }
function fmtDate(s: string | null): string {
  if (!s) return "—"
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) { const [y, m, d] = s.slice(0, 10).split("-"); return `${d}-${m}-${y}` }
  return s.length > 12 ? s.slice(0, 11) : s
}
const BUCKET: Record<string, string> = {
  at_risk: "bg-red-100 text-red-700", attention: "bg-amber-100 text-amber-700",
  review: "bg-blue-100 text-blue-700", unbooked: "bg-slate-200 text-slate-600", duplicate: "bg-gray-200 text-gray-500",
}

type TabKey = "exceptions" | "deadlines" | "ims" | "register"
type Align = "left" | "right" | "center"
interface Col<T> { label: string; align?: Align; w?: string; render: (r: T) => React.ReactNode }

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")

// One spreadsheet grid: column letters + header labels + numbered rows + gridlines +
// blank filler rows so it reads like a real sheet. `rowRef` makes each row clickable
// as a Reakon-AI reference (via data-ai-ref, captured by the AssistantDock).
function Grid<T>({ columns, rows, minRows = 16, rowRef }: { columns: Col<T>[]; rows: T[]; minRows?: number; rowRef?: (r: T) => string }) {
  const pad = Math.max(0, minRows - rows.length)
  const cellBase = "border border-gray-200 px-2.5 py-[5px] whitespace-nowrap text-[12.5px] text-gray-800 group-hover:bg-[#f3f9f4]"
  const gutter = "sticky left-0 z-10 w-9 min-w-9 border border-gray-300 bg-[#f7f7f7] text-center text-[11px] leading-5 text-gray-400 tabular-nums group-hover:bg-[#eaf3ea]"
  const alignCls = (a?: Align) => (a === "right" ? "text-right tabular-nums" : a === "center" ? "text-center" : "text-left")
  return (
    <div className="overflow-auto" style={{ maxHeight: "calc(100vh - 300px)" }}>
      <table className="w-full min-w-max border-collapse">
        <thead className="sticky top-0 z-20">
          <tr>
            <th className="sticky left-0 z-30 w-9 min-w-9 border border-gray-300 bg-[#eef0ee]" />
            {columns.map((c, i) => (
              <th key={i} className="border border-gray-300 bg-[#eef0ee] px-2 py-[2px] text-center text-[10px] font-normal text-gray-400" style={{ minWidth: c.w }}>{LETTERS[i]}</th>
            ))}
          </tr>
          <tr>
            <th className="sticky left-0 z-30 w-9 min-w-9 border border-gray-300 bg-[#e9f2ea]" />
            {columns.map((c, i) => (
              <th key={i} className={`border border-gray-300 bg-[#eef5ee] px-2.5 py-[6px] text-[11px] font-semibold uppercase tracking-wide text-gray-600 ${alignCls(c.align)}`} style={{ minWidth: c.w }}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr
              key={ri}
              className={`group ${rowRef ? "cursor-pointer" : ""}`}
              {...(rowRef ? { "data-ai-ref": rowRef(r), title: "Click to reference this row in Reakon AI" } : {})}
            >
              <td className={gutter}>{ri + 1}</td>
              {columns.map((c, ci) => <td key={ci} className={`${cellBase} ${alignCls(c.align)}`} style={{ minWidth: c.w }}>{c.render(r)}</td>)}
            </tr>
          ))}
          {Array.from({ length: pad }).map((_, ri) => (
            <tr key={`p${ri}`} className="group">
              <td className={gutter}>{rows.length + ri + 1}</td>
              {columns.map((_, ci) => <td key={ci} className="border border-gray-200 px-2.5 py-[5px] group-hover:bg-[#f3f9f4]">&nbsp;</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function CaClientDetailView({ detail, isDemo }: { detail: CaClientDetail; isDemo: boolean }) {
  const [tab, setTab] = useState<TabKey>("exceptions")
  const [q, setQ] = useState("")
  const c = detail.client
  const s = detail.summary
  const initials = (c.name || "C").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()
  const health = s.claimable > 0 ? Math.max(20, Math.min(98, Math.round(92 - Math.min(45, (s.atRisk / s.claimable) * 100) - (s.nextDeadlineDays < 0 ? 15 : 0)))) : 70
  const healthTone = health >= 80 ? "text-emerald-700 bg-emerald-50" : health >= 55 ? "text-amber-700 bg-amber-50" : "text-red-700 bg-red-50"

  const TABS: { key: TabKey; label: string; count: number }[] = [
    { key: "exceptions", label: "Reconciliation", count: detail.rows.length },
    { key: "deadlines", label: "Deadlines", count: detail.deadlines.length },
    { key: "ims", label: "IMS", count: detail.ims.length },
    { key: "register", label: "2B Register", count: detail.register.length },
  ]
  const t = (v: string) => v.toLowerCase().includes(q.trim().toLowerCase())
  const exRows = useMemo(() => detail.rows.filter((r) => !q || t(r.vendor + r.gstin + r.invoiceNo + r.statusLabel)), [detail.rows, q]) // eslint-disable-line
  const dlRows = useMemo(() => detail.deadlines.filter((r) => !q || t(r.title + r.subtitle)), [detail.deadlines, q]) // eslint-disable-line
  const imsRows = useMemo(() => detail.ims.filter((r) => !q || t(r.supplier + r.gstin + r.docNumber)), [detail.ims, q]) // eslint-disable-line
  const regRows = useMemo(() => detail.register.filter((r) => !q || t(r.supplier + r.gstin + r.invoiceNo + r.period)), [detail.register, q]) // eslint-disable-line

  const exCols: Col<CaClientInvoiceRow>[] = [
    { label: "Status", w: "104px", render: (r) => <span className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium ${BUCKET[r.bucket] ?? BUCKET.review}`}>{r.statusLabel}</span> },
    { label: "Vendor", w: "220px", render: (r) => <div><div className="font-medium text-gray-900">{r.vendor}</div><div className="font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { label: "Invoice", w: "120px", render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.invoiceNo}</span> },
    { label: "Date", w: "88px", render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { label: "Taxable", align: "right", w: "96px", render: (r) => (r.taxable != null ? inr(r.taxable) : "—") },
    { label: "Tax at stake", align: "right", w: "104px", render: (r) => <span className={`font-medium ${r.bucket === "at_risk" ? "text-red-600" : "text-gray-800"}`}>{inr(r.tax)}</span> },
    { label: "Src", align: "center", w: "48px", render: (r) => <span className="text-gray-400">{r.source}</span> },
    { label: "Why", w: "340px", render: (r) => <span className="text-[11.5px] text-gray-500" style={{ whiteSpace: "normal" }}>{r.reasoning}</span> },
  ]
  const dlCols: Col<CaDeadlineRow>[] = [
    { label: "Deadline", w: "360px", render: (r) => <div style={{ whiteSpace: "normal" }}><div className="font-medium text-gray-900">{r.title}</div><div className="text-[11px] text-gray-500">{r.subtitle}</div></div> },
    { label: "Due", w: "96px", render: (r) => <span className="text-gray-500">{fmtDate(r.due)}</span> },
    { label: "When", w: "96px", render: (r) => <span className={daysTone(r.daysLeft)}>{daysText(r.daysLeft)}</span> },
    { label: "Amount", align: "right", w: "104px", render: (r) => (r.amount ? inr(r.amount) : "—") },
  ]
  const imsCols: Col<CaImsRow>[] = [
    { label: "Supplier", w: "220px", render: (r) => <div><div className="font-medium text-gray-900">{r.supplier}</div><div className="font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { label: "Doc", w: "120px", render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.docNumber}</span> },
    { label: "Date", w: "88px", render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { label: "Tax", align: "right", w: "96px", render: (r) => inr(r.tax) },
    { label: "Section", align: "center", w: "80px", render: (r) => <span className="uppercase text-gray-500">{r.section}</span> },
    { label: "Cutoff", w: "104px", render: (r) => <span className={r.pastCutoff ? "font-medium text-red-600" : "text-gray-500"}>{r.pastCutoff ? "past cutoff" : fmtDate(r.deadline)}</span> },
  ]
  const regCols: Col<CaRegisterRow>[] = [
    { label: "Supplier", w: "220px", render: (r) => <div><div className="font-medium text-gray-900">{r.supplier}</div><div className="font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { label: "Invoice", w: "120px", render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.invoiceNo}</span> },
    { label: "Date", w: "88px", render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { label: "Period", w: "88px", render: (r) => <span className="text-gray-500">{r.period}</span> },
    { label: "Taxable", align: "right", w: "104px", render: (r) => inr(r.taxable) },
    { label: "Tax", align: "right", w: "104px", render: (r) => <span className="font-medium text-gray-900">{inr(r.tax)}</span> },
    { label: "ITC", align: "center", w: "80px", render: (r) => <span className={r.itcAvailable ? "text-emerald-600" : "text-gray-400"}>{r.itcAvailable ? "available" : "blocked"}</span> },
  ]

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`
    let head: string[] = [], lines: string[] = []
    if (tab === "exceptions") { head = ["Status", "Vendor", "GSTIN", "Invoice", "Date", "Taxable", "Tax", "Source", "Why"]; lines = exRows.map((r) => [r.statusLabel, r.vendor, r.gstin, r.invoiceNo, r.date, r.taxable ?? "", r.tax, r.source, r.reasoning].map(esc).join(",")) }
    else if (tab === "deadlines") { head = ["Deadline", "Detail", "Due", "DaysLeft", "Amount"]; lines = dlRows.map((r) => [r.title, r.subtitle, fmtDate(r.due), r.daysLeft, r.amount ?? ""].map(esc).join(",")) }
    else if (tab === "ims") { head = ["Supplier", "GSTIN", "Doc", "Date", "Tax", "Section", "Cutoff"]; lines = imsRows.map((r) => [r.supplier, r.gstin, r.docNumber, r.date, r.tax, r.section, fmtDate(r.deadline)].map(esc).join(",")) }
    else { head = ["Supplier", "GSTIN", "Invoice", "Date", "Period", "Taxable", "Tax", "ITC"]; lines = regRows.map((r) => [r.supplier, r.gstin, r.invoiceNo, r.date, r.period, r.taxable, r.tax, r.itcAvailable ? "available" : "blocked"].map(esc).join(",")) }
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" })
    const url = URL.createObjectURL(blob); const a = document.createElement("a")
    a.href = url; a.download = `reakon-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${tab}.csv`; a.click(); URL.revokeObjectURL(url)
  }
  const active = TABS.find((x) => x.key === tab)!
  const shown = tab === "exceptions" ? exRows.length : tab === "deadlines" ? dlRows.length : tab === "ims" ? imsRows.length : regRows.length

  return (
    <div className="flex min-h-screen flex-col font-sans text-gray-900" style={{ background: "#f3f4f6" }}>
      {/* app bar */}
      <header className="flex items-center gap-4 border-b border-gray-300 bg-white px-5 py-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/reakon-logo-black.png" alt="Reakon" className="h-4 w-auto" />
        <span className="h-4 w-px bg-gray-200" />
        <Link href="/ca" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft className="h-4 w-4" /> Book</Link>
        <span className="text-gray-300">/</span>
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gray-900 text-[11px] font-semibold text-white">{initials}</span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold">{c.name}{isDemo && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">Demo</span>}</p>
          <p className="truncate font-mono text-[11px] text-gray-400">{c.gstin} · {c.state}</p>
        </div>
        <span className={`ml-2 hidden rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline ${healthTone}`}>Health {health}</span>
        <button onClick={exportCsv} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Download className="h-3.5 w-3.5" /> Export sheet
        </button>
      </header>

      {/* KPI band */}
      <div className="grid grid-cols-2 gap-px border-b border-gray-300 bg-gray-300 sm:grid-cols-5">
        <Kpi label="Claimable ITC" value={inrC(s.claimable)} tone="text-emerald-700" icon={<ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />} />
        <Kpi label="At-risk ITC" value={s.atRisk > 0 ? inrC(s.atRisk) : "—"} tone="text-red-700" icon={<AlertTriangle className="h-3.5 w-3.5 text-red-500" />} />
        <Kpi label="Unclaimed" value={s.unclaimed > 0 ? inrC(s.unclaimed) : "—"} tone="text-amber-700" icon={<Inbox className="h-3.5 w-3.5 text-amber-500" />} />
        <Kpi label="Reconciled" value={`${Math.round(s.reconciledPct)}%`} tone="text-gray-900" icon={<GitCompareArrows className="h-3.5 w-3.5 text-gray-400" />} sub={`${s.matched} matched`} />
        <Kpi label="Next deadline" value={s.nextDeadline} tone="text-gray-900" icon={<Clock className="h-3.5 w-3.5 text-gray-400" />} sub={daysText(s.nextDeadlineDays)} />
      </div>

      {/* toolbar: sheet name + search (formula-bar-ish) */}
      <div className="flex items-center gap-3 border-b border-gray-300 bg-[#f9fafb] px-4 py-1.5">
        <span className="text-xs font-semibold text-gray-600">{active.label}</span>
        <span className="rounded bg-gray-200 px-1.5 text-[11px] text-gray-500">{shown} rows</span>
        <div className="ml-auto flex w-64 items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2 py-1">
          <Search className="h-3.5 w-3.5 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" className="w-full bg-transparent text-[13px] outline-none placeholder:text-gray-400" />
          {q && <button onClick={() => setQ("")} className="text-gray-400 hover:text-gray-600"><X className="h-3.5 w-3.5" /></button>}
        </div>
      </div>

      {/* the sheet — every row is click-to-reference for Reakon AI */}
      <div className="flex-1 bg-white">
        {tab === "exceptions" && <Grid columns={exCols} rows={exRows} rowRef={(r) => `${r.statusLabel}: ${r.vendor} (${r.gstin}) invoice ${r.invoiceNo} dated ${fmtDate(r.date)}, tax at stake ${inr(r.tax)}${r.taxable != null ? `, taxable ${inr(r.taxable)}` : ""} — ${r.reasoning}`} />}
        {tab === "deadlines" && <Grid columns={dlCols} rows={dlRows} rowRef={(r) => `Deadline: ${r.title} — due ${fmtDate(r.due)} (${daysText(r.daysLeft)})${r.amount ? `, ${inr(r.amount)} at stake` : ""}`} />}
        {tab === "ims" && <Grid columns={imsCols} rows={imsRows} rowRef={(r) => `IMS invoice ${r.docNumber} from ${r.supplier} (${r.gstin}), tax ${inr(r.tax)}, ${r.pastCutoff ? "PAST the deemed-acceptance cutoff" : `cutoff ${fmtDate(r.deadline)}`}`} />}
        {tab === "register" && <Grid columns={regCols} rows={regRows} rowRef={(r) => `2B invoice ${r.invoiceNo} from ${r.supplier} (${r.gstin}), ${r.period}, taxable ${inr(r.taxable)}, tax ${inr(r.tax)}, ITC ${r.itcAvailable ? "available" : "blocked"}`} />}
      </div>

      {/* worksheet tabs (Excel-style, bottom) */}
      <div className="sticky bottom-0 z-30 flex items-end gap-0.5 border-t border-gray-300 bg-[#f0f1f0] px-2 pt-1">
        {TABS.map((x) => {
          const on = tab === x.key
          return (
            <button key={x.key} onClick={() => { setTab(x.key); setQ("") }}
              className={`-mb-px rounded-t-md border px-3.5 py-1.5 text-xs font-medium transition-colors ${on ? "border-gray-300 border-b-white border-t-2 border-t-[#217346] bg-white text-[#1a5c38]" : "border-transparent text-gray-500 hover:bg-gray-200/70"}`}>
              {x.label} <span className={`ml-1 rounded px-1 text-[10px] ${on ? "bg-[#e6f2ea] text-[#217346]" : "bg-gray-200 text-gray-500"}`}>{x.count}</span>
            </button>
          )
        })}
        {detail.lastRun && <span className="ml-auto px-2 py-1.5 text-[11px] text-gray-400">reconciled {fmtDate(detail.lastRun)}</span>}
      </div>

      {/* Reakon AI — footer dock; every sheet row + KPI is click-to-reference */}
      <AssistantDock mode="ca" clientId={c.id} clientName={c.name} demo={isDemo} bottomOffset="3.4rem" />
    </div>
  )
}

function Kpi({ label, value, sub, tone, icon }: { label: string; value: string; sub?: string; tone: string; icon: React.ReactNode }) {
  return (
    <div className="cursor-pointer bg-white px-4 py-2.5" data-ai-ref={`${label}: ${value}${sub ? ` (${sub})` : ""}`} title="Click to reference in Reakon AI">
      <div className="flex items-center justify-between"><p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{label}</p>{icon}</div>
      <p className={`mt-0.5 text-lg font-semibold tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="text-[11px] text-gray-400">{sub}</p>}
    </div>
  )
}
