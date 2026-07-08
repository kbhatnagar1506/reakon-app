"use client"

// A CA's workspace for ONE client — their full GST picture as a dense, tabbed
// "Reakon Excel": reconciliation exceptions, deadlines, IMS, and the 2B register.
// Data comes from lib/ca/portal getCaClientDetail (real, auth-gated) or the demo set.

import { useMemo, useState } from "react"
import {
  ArrowLeft, Search, Download, AlertTriangle, CheckCircle2, Clock, ShieldCheck,
  FileSpreadsheet, Inbox, GitCompareArrows, CalendarClock, X,
} from "lucide-react"
import Link from "next/link"
import type { CaClientDetail } from "@/lib/ca/portal"

function inr(n: number | null | undefined): string { return "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN") }
function inrC(n: number): string {
  if (Math.abs(n) >= 1e7) return "₹" + (n / 1e7).toFixed(2).replace(/\.00$/, "") + "Cr"
  if (Math.abs(n) >= 1e5) return "₹" + (n / 1e5).toFixed(2).replace(/\.00$/, "") + "L"
  if (Math.abs(n) >= 1e3) return "₹" + (n / 1e3).toFixed(0) + "k"
  return "₹" + Math.round(n)
}
function daysText(d: number): string {
  if (d < 0) return `${Math.abs(d)}d overdue`
  if (d === 0) return "today"; if (d === 1) return "tomorrow"; if (d > 300) return "—"
  return `in ${d}d`
}
function daysTone(d: number): string {
  if (d < 0) return "text-red-700 font-semibold"; if (d <= 3) return "text-red-600"; if (d <= 7) return "text-amber-600"; return "text-gray-500"
}
function fmtDate(s: string | null): string {
  if (!s) return "—"
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(s); if (iso) { const [y, m, d] = s.slice(0, 10).split("-"); return `${d}-${m}-${y}` }
  return s.length > 12 ? s.slice(0, 11) : s
}

const BUCKET: Record<string, { label: string; cls: string }> = {
  at_risk: { label: "At risk", cls: "bg-red-50 text-red-700" },
  attention: { label: "Attention", cls: "bg-amber-50 text-amber-700" },
  review: { label: "Review", cls: "bg-blue-50 text-blue-700" },
  unbooked: { label: "Unbooked", cls: "bg-slate-100 text-slate-600" },
  duplicate: { label: "Duplicate", cls: "bg-gray-100 text-gray-500" },
}

type TabKey = "exceptions" | "deadlines" | "ims" | "register"

export default function CaClientDetailView({ detail, isDemo }: { detail: CaClientDetail; isDemo: boolean }) {
  const [tab, setTab] = useState<TabKey>("exceptions")
  const [q, setQ] = useState("")
  const c = detail.client
  const s = detail.summary

  const initials = (c.name || "C").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()
  const health = s.claimable > 0 ? Math.max(20, Math.min(98, Math.round(92 - Math.min(45, (s.atRisk / s.claimable) * 100) - (s.nextDeadlineDays < 0 ? 15 : 0)))) : 70
  const healthTone = health >= 80 ? "text-emerald-700 bg-emerald-50" : health >= 55 ? "text-amber-700 bg-amber-50" : "text-red-700 bg-red-50"

  const TABS: { key: TabKey; label: string; icon: typeof Inbox; count: number }[] = [
    { key: "exceptions", label: "Reconciliation", icon: GitCompareArrows, count: detail.rows.length },
    { key: "deadlines", label: "Deadlines", icon: CalendarClock, count: detail.deadlines.length },
    { key: "ims", label: "IMS", icon: Inbox, count: detail.ims.length },
    { key: "register", label: "2B Register", icon: FileSpreadsheet, count: detail.register.length },
  ]

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase()
    const match = (...vals: (string | number | null | undefined)[]) => !t || vals.some((v) => String(v ?? "").toLowerCase().includes(t))
    if (tab === "exceptions") return detail.rows.filter((r) => match(r.vendor, r.gstin, r.invoiceNo, r.statusLabel))
    if (tab === "deadlines") return detail.deadlines.filter((d) => match(d.title, d.subtitle))
    if (tab === "ims") return detail.ims.filter((i) => match(i.supplier, i.gstin, i.docNumber))
    return detail.register.filter((i) => match(i.supplier, i.gstin, i.invoiceNo, i.period))
  }, [tab, q, detail])

  function exportCsv() {
    let head: string[] = [], lines: string[] = []
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`
    if (tab === "exceptions") { head = ["Status", "Vendor", "GSTIN", "Invoice", "Date", "Taxable", "Tax", "Source", "Why"]; lines = (filtered as typeof detail.rows).map((r) => [r.statusLabel, r.vendor, r.gstin, r.invoiceNo, r.date, r.taxable ?? "", r.tax, r.source, r.reasoning].map(esc).join(",")) }
    else if (tab === "deadlines") { head = ["Title", "Detail", "Due", "DaysLeft", "Amount"]; lines = (filtered as typeof detail.deadlines).map((d) => [d.title, d.subtitle, fmtDate(d.due), d.daysLeft, d.amount ?? ""].map(esc).join(",")) }
    else if (tab === "ims") { head = ["Supplier", "GSTIN", "Doc", "Date", "Tax", "Section", "Cutoff"]; lines = (filtered as typeof detail.ims).map((i) => [i.supplier, i.gstin, i.docNumber, i.date, i.tax, i.section, fmtDate(i.deadline)].map(esc).join(",")) }
    else { head = ["Supplier", "GSTIN", "Invoice", "Date", "Period", "Taxable", "Tax", "ITC"].map(String); lines = (filtered as typeof detail.register).map((i) => [i.supplier, i.gstin, i.invoiceNo, i.date, i.period, i.taxable, i.tax, i.itcAvailable ? "available" : "blocked"].map(esc).join(",")) }
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" })
    const url = URL.createObjectURL(blob); const a = document.createElement("a")
    a.href = url; a.download = `reakon-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${tab}.csv`; a.click(); URL.revokeObjectURL(url)
  }

  return (
    <div className="min-h-screen font-sans text-gray-900" style={{ background: "radial-gradient(900px 380px at 100% 0%, rgba(16,185,129,0.06), transparent 60%), linear-gradient(180deg,#fafafa,#ffffff 55%)" }}>
      {/* top bar */}
      <header className="sticky top-0 z-30 border-b border-gray-200/70 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center gap-4 px-5 py-3">
          <Link href="/ca" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft className="h-4 w-4" /> Book</Link>
          <span className="text-gray-300">/</span>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-gray-900 text-xs font-semibold text-white">{initials}</span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">{c.name}{isDemo && <span className="ml-2 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">Demo</span>}</p>
              <p className="truncate font-mono text-[11px] text-gray-400">{c.gstin} · {c.state}</p>
            </div>
          </div>
          <button onClick={exportCsv} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <Download className="h-3.5 w-3.5" /> Export {TABS.find((t) => t.key === tab)!.label}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 py-6">
        {/* KPI strip */}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Kpi label="Claimable ITC" value={inrC(s.claimable)} tone="emerald" icon={<ShieldCheck className="h-4 w-4 text-emerald-500" />} />
          <Kpi label="At-risk ITC" value={s.atRisk > 0 ? inrC(s.atRisk) : "—"} tone="red" icon={<AlertTriangle className="h-4 w-4 text-red-500" />} />
          <Kpi label="Unclaimed" value={s.unclaimed > 0 ? inrC(s.unclaimed) : "—"} tone="amber" icon={<Inbox className="h-4 w-4 text-amber-500" />} />
          <Kpi label="Reconciled" value={`${Math.round(s.reconciledPct)}%`} tone="gray" icon={<GitCompareArrows className="h-4 w-4 text-gray-400" />} sub={`${s.matched} matched`} />
          <Kpi label="Next deadline" value={s.nextDeadline} tone="gray" icon={<Clock className="h-4 w-4 text-gray-400" />} sub={daysText(s.nextDeadlineDays)} />
        </div>

        {/* health chip + last reconciled */}
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-gray-500">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${healthTone}`}>GST health {health}/100</span>
          {detail.lastRun && <span>· reconciled {fmtDate(detail.lastRun)}</span>}
          {s.needsAttention > 0 && <span>· {s.needsAttention} need attention</span>}
          {s.review > 0 && <span>· {s.review} in review</span>}
        </div>

        {/* tabs */}
        <div className="mb-3 flex flex-wrap gap-1.5">
          {TABS.map((t) => {
            const on = tab === t.key
            return (
              <button key={t.key} onClick={() => { setTab(t.key); setQ("") }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${on ? "bg-gray-900 text-white" : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-50"}`}>
                <t.icon className="h-3.5 w-3.5" /> {t.label}
                <span className={`rounded-full px-1.5 text-xs ${on ? "bg-white/20" : "bg-gray-100 text-gray-500"}`}>{t.count}</span>
              </button>
            )
          })}
        </div>

        {/* search */}
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 shadow-sm focus-within:border-gray-400">
          <Search className="h-4 w-4 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${TABS.find((t) => t.key === tab)!.label.toLowerCase()}…`} className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400" />
          {q && <button onClick={() => setQ("")} className="text-gray-400 hover:text-gray-600"><X className="h-4 w-4" /></button>}
        </div>

        {/* the sheet */}
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            {tab === "exceptions" && <ExceptionsTable rows={filtered as typeof detail.rows} />}
            {tab === "deadlines" && <DeadlinesTable rows={filtered as typeof detail.deadlines} />}
            {tab === "ims" && <ImsTable rows={filtered as typeof detail.ims} />}
            {tab === "register" && <RegisterTable rows={filtered as typeof detail.register} />}
          </div>
          <div className="border-t border-gray-100 px-4 py-2 text-xs text-gray-400">Showing {filtered.length} row{filtered.length === 1 ? "" : "s"}</div>
        </div>
      </main>
    </div>
  )
}

function Kpi({ label, value, sub, tone, icon }: { label: string; value: string; sub?: string; tone: "emerald" | "red" | "amber" | "gray"; icon: React.ReactNode }) {
  const t = { emerald: "text-emerald-700", red: "text-red-700", amber: "text-amber-700", gray: "text-gray-900" }[tone]
  return (
    <div className="rounded-2xl border border-gray-100 bg-white px-4 py-3.5" style={{ boxShadow: "0 1px 3px rgba(16,24,40,0.05),0 10px 28px -10px rgba(16,24,40,0.10)" }}>
      <div className="flex items-center justify-between"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>{icon}</div>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${t}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-gray-400">{sub}</p>}
    </div>
  )
}

const TH = "px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500"
const TD = "px-3 py-2.5 align-top"

function Empty({ text }: { text: string }) {
  return <div className="px-4 py-14 text-center text-sm text-gray-400">{text}</div>
}

function ExceptionsTable({ rows }: { rows: import("@/lib/ca/portal").CaClientInvoiceRow[] }) {
  if (!rows.length) return <Empty text="No reconciliation exceptions — this client is clean. ✅" />
  return (
    <table className="w-full min-w-[900px] border-collapse text-sm">
      <thead><tr className="border-b border-gray-200 bg-gray-50/80">
        <th className={TH}>Status</th><th className={TH}>Vendor</th><th className={TH}>Invoice</th><th className={TH}>Date</th>
        <th className={`${TH} text-right`}>Taxable</th><th className={`${TH} text-right`}>Tax at stake</th><th className={TH}>Src</th><th className={TH}>Why</th>
      </tr></thead>
      <tbody>
        {rows.map((r) => { const b = BUCKET[r.bucket] ?? BUCKET.review; return (
          <tr key={r.id} className="border-b border-gray-100 last:border-0 hover:bg-gray-50/60">
            <td className={TD}><span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${b.cls}`}>{r.statusLabel}</span></td>
            <td className={TD}><p className="font-medium text-gray-900">{r.vendor}</p><p className="font-mono text-[11px] text-gray-400">{r.gstin}</p></td>
            <td className={`${TD} font-mono text-xs text-gray-600`}>{r.invoiceNo}</td>
            <td className={`${TD} text-xs text-gray-500`}>{fmtDate(r.date)}</td>
            <td className={`${TD} text-right tabular-nums text-gray-600`}>{r.taxable != null ? inr(r.taxable) : "—"}</td>
            <td className={`${TD} text-right tabular-nums font-medium ${r.bucket === "at_risk" ? "text-red-600" : "text-gray-800"}`}>{inr(r.tax)}</td>
            <td className={`${TD} text-xs text-gray-400`}>{r.source}</td>
            <td className={`${TD} max-w-xs text-xs text-gray-500`}>{r.reasoning}</td>
          </tr>) })}
      </tbody>
    </table>
  )
}

function DeadlinesTable({ rows }: { rows: import("@/lib/ca/portal").CaDeadlineRow[] }) {
  if (!rows.length) return <Empty text="No upcoming deadlines. ✅" />
  return (
    <table className="w-full min-w-[720px] border-collapse text-sm">
      <thead><tr className="border-b border-gray-200 bg-gray-50/80"><th className={TH}>Deadline</th><th className={TH}>Due</th><th className={TH}>When</th><th className={`${TH} text-right`}>Amount</th></tr></thead>
      <tbody>
        {rows.map((d, i) => (
          <tr key={i} className="border-b border-gray-100 last:border-0 hover:bg-gray-50/60">
            <td className={TD}><p className="font-medium text-gray-900">{d.title}</p><p className="text-xs text-gray-500">{d.subtitle}</p></td>
            <td className={`${TD} text-xs text-gray-500`}>{fmtDate(d.due)}</td>
            <td className={`${TD} text-xs ${daysTone(d.daysLeft)}`}>{daysText(d.daysLeft)}</td>
            <td className={`${TD} text-right tabular-nums text-gray-800`}>{d.amount ? inr(d.amount) : "—"}</td>
          </tr>))}
      </tbody>
    </table>
  )
}

function ImsTable({ rows }: { rows: import("@/lib/ca/portal").CaImsRow[] }) {
  if (!rows.length) return <Empty text="No pending IMS invoices. ✅" />
  return (
    <table className="w-full min-w-[760px] border-collapse text-sm">
      <thead><tr className="border-b border-gray-200 bg-gray-50/80"><th className={TH}>Supplier</th><th className={TH}>Doc</th><th className={TH}>Date</th><th className={`${TH} text-right`}>Tax</th><th className={TH}>Section</th><th className={TH}>Cutoff</th></tr></thead>
      <tbody>
        {rows.map((i, k) => (
          <tr key={k} className="border-b border-gray-100 last:border-0 hover:bg-gray-50/60">
            <td className={TD}><p className="font-medium text-gray-900">{i.supplier}</p><p className="font-mono text-[11px] text-gray-400">{i.gstin}</p></td>
            <td className={`${TD} font-mono text-xs text-gray-600`}>{i.docNumber}</td>
            <td className={`${TD} text-xs text-gray-500`}>{fmtDate(i.date)}</td>
            <td className={`${TD} text-right tabular-nums text-gray-800`}>{inr(i.tax)}</td>
            <td className={`${TD} text-xs uppercase text-gray-500`}>{i.section}</td>
            <td className={`${TD} text-xs ${i.pastCutoff ? "text-red-600 font-medium" : "text-gray-500"}`}>{i.pastCutoff ? "past cutoff" : fmtDate(i.deadline)}</td>
          </tr>))}
      </tbody>
    </table>
  )
}

function RegisterTable({ rows }: { rows: import("@/lib/ca/portal").CaRegisterRow[] }) {
  if (!rows.length) return <Empty text="No 2B invoices in the window yet." />
  return (
    <table className="w-full min-w-[860px] border-collapse text-sm">
      <thead><tr className="border-b border-gray-200 bg-gray-50/80"><th className={TH}>Supplier</th><th className={TH}>Invoice</th><th className={TH}>Date</th><th className={TH}>Period</th><th className={`${TH} text-right`}>Taxable</th><th className={`${TH} text-right`}>Tax</th><th className={TH}>ITC</th></tr></thead>
      <tbody>
        {rows.map((i, k) => (
          <tr key={k} className="border-b border-gray-100 last:border-0 hover:bg-gray-50/60">
            <td className={TD}><p className="font-medium text-gray-900">{i.supplier}</p><p className="font-mono text-[11px] text-gray-400">{i.gstin}</p></td>
            <td className={`${TD} font-mono text-xs text-gray-600`}>{i.invoiceNo}</td>
            <td className={`${TD} text-xs text-gray-500`}>{fmtDate(i.date)}</td>
            <td className={`${TD} text-xs text-gray-500`}>{i.period}</td>
            <td className={`${TD} text-right tabular-nums text-gray-600`}>{inr(i.taxable)}</td>
            <td className={`${TD} text-right tabular-nums font-medium text-gray-900`}>{inr(i.tax)}</td>
            <td className={TD}>{i.itcAvailable ? <span className="inline-flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" /> available</span> : <span className="text-xs text-gray-400">blocked</span>}</td>
          </tr>))}
      </tbody>
    </table>
  )
}
