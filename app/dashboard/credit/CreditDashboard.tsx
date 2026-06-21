"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from "recharts"
import {
  Loader2, RefreshCcw, Search, ShieldCheck, ShieldAlert,
  TrendingUp, FileText, Building2, ArrowUpDown, CheckCircle2, Clock, XCircle, MinusCircle,
} from "lucide-react"
import type { CreditData, CreditInvoice, ImsStatus } from "@/lib/gst/invoices"

// ── formatters ──────────────────────────────────────────────────────────────
const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n)

function inrCompact(n: number): string {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`
  if (n >= 1e3) return `₹${(n / 1e3).toFixed(1)}K`
  return `₹${Math.round(n)}`
}

function fmtSynced(iso: string | null): string {
  if (!iso) return "never"
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

// ── IMS status presentation ─────────────────────────────────────────────────
const IMS_META: Record<ImsStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  accepted:  { label: "Accepted", cls: "bg-green-50 text-green-700 border-green-200",   Icon: CheckCircle2 },
  pending:   { label: "Pending",  cls: "bg-amber-50 text-amber-700 border-amber-200",   Icon: Clock },
  rejected:  { label: "Rejected", cls: "bg-red-50 text-red-700 border-red-200",         Icon: XCircle },
  no_action: { label: "No action",cls: "bg-gray-50 text-gray-500 border-gray-200",      Icon: MinusCircle },
}

function ImsBadge({ status }: { status: ImsStatus }) {
  const m = IMS_META[status]
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${m.cls}`}>
      <m.Icon className="w-3 h-3" /> {m.label}
    </span>
  )
}

// ── KPI card ────────────────────────────────────────────────────────────────
function Kpi({ label, value, sub, Icon, accent }: {
  label: string; value: string; sub?: string; Icon: typeof TrendingUp; accent?: boolean
}) {
  return (
    <div className={`rounded-xl border px-5 py-4 ${accent ? "bg-black border-black" : "bg-white border-gray-200"}`}>
      <div className="flex items-center justify-between">
        <p className={`text-xs font-medium uppercase tracking-wide ${accent ? "text-white/60" : "text-gray-500"}`}>{label}</p>
        <Icon className={`w-4 h-4 ${accent ? "text-white/40" : "text-gray-300"}`} />
      </div>
      <p className={`text-2xl font-semibold mt-2 ${accent ? "text-white" : "text-gray-900"}`}>{value}</p>
      {sub && <p className={`text-xs mt-1 ${accent ? "text-white/50" : "text-gray-400"}`}>{sub}</p>}
    </div>
  )
}

// ── trend chart ─────────────────────────────────────────────────────────────
function TrendChart({ data }: { data: CreditData["trend"] }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-5 py-4">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">ITC by month</h3>
          <p className="text-xs text-gray-400 mt-0.5">GSTR-2B inward credit, last {data.length} months</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-gray-500">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-gray-900" /> Available</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-gray-200" /> Not available</span>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#9ca3af" }} />
          <YAxis tickFormatter={(v) => inrCompact(Number(v))} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#9ca3af" }} width={56} />
          <Tooltip
            cursor={{ fill: "#f9fafb" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const p = payload[0].payload as CreditData["trend"][number]
              return (
                <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-sm text-xs">
                  <p className="font-semibold text-gray-900 mb-1">{p.fullLabel}</p>
                  <p className="text-gray-600">Available: <span className="font-medium text-gray-900">{inr(p.itcAvailable)}</span></p>
                  <p className="text-gray-600">Not available: <span className="font-medium text-gray-900">{inr(p.itcUnavailable)}</span></p>
                  <p className="text-gray-400 mt-0.5">{p.invoices} invoices</p>
                </div>
              )
            }}
          />
          <Bar dataKey="itcAvailable" stackId="a" fill="#111827" radius={[0, 0, 0, 0]} />
          <Bar dataKey="itcUnavailable" stackId="a" fill="#e5e7eb" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── main ────────────────────────────────────────────────────────────────────
type Tab = "invoices" | "suppliers"
type ItcFilter = "all" | "available" | "unavailable"
type SortKey = "date" | "tax" | "taxable"

export default function CreditDashboard({ data, gstin }: { data: CreditData; gstin: string | null }) {
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("invoices")

  const [search, setSearch] = useState("")
  const [period, setPeriod] = useState<string>("all")
  const [itcFilter, setItcFilter] = useState<ItcFilter>("all")
  const [imsFilter, setImsFilter] = useState<ImsStatus | "all">("all")
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "date", dir: "desc" })

  const { invoices, trend, suppliers, periods, kpis } = data

  async function refresh() {
    setSyncing(true); setError(null)
    try {
      const res = await fetch("/api/gst/sync", { method: "POST" })
      const body = await res.json()
      if (!res.ok) setError(body.error ?? "Sync failed.")
      else router.refresh()
    } catch { setError("Network error.") }
    finally { setSyncing(false) }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let rows = invoices.filter((i) => {
      if (period !== "all" && i.period !== period) return false
      if (itcFilter === "available" && !i.itcAvailable) return false
      if (itcFilter === "unavailable" && i.itcAvailable) return false
      if (imsFilter !== "all" && i.imsStatus !== imsFilter) return false
      if (q && !(`${i.supplierName} ${i.supplierGstin} ${i.invoiceNo}`.toLowerCase().includes(q))) return false
      return true
    })
    const dir = sort.dir === "asc" ? 1 : -1
    rows = [...rows].sort((a, b) => {
      const v = sort.key === "date" ? a.dateKey - b.dateKey
        : sort.key === "tax" ? a.totalTax - b.totalTax
        : a.taxable - b.taxable
      return v * dir
    })
    return rows
  }, [invoices, search, period, itcFilter, imsFilter, sort])

  const filteredTax = useMemo(() => filtered.reduce((s, i) => s + i.totalTax, 0), [filtered])

  function toggleSort(key: SortKey) {
    setSort((s) => s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" })
  }

  const hasData = invoices.length > 0

  return (
    <div>
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Input Tax Credit</h1>
          <p className="text-sm text-gray-500 mt-1">
            {gstin && <span className="font-medium text-gray-700">{gstin}</span>}
            {gstin && " · "}12 months of GSTR-2B · synced {fmtSynced(data.lastSynced)}
          </p>
        </div>
        <button
          onClick={refresh}
          disabled={syncing}
          className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-60 transition-colors"
        >
          {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
          {syncing ? "Syncing…" : "Sync"}
        </button>
      </div>

      {error && (
        <div className="mb-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <ShieldAlert className="w-4 h-4 mt-0.5 flex-shrink-0" /><span>{error}</span>
        </div>
      )}

      {!hasData ? (
        <div className="rounded-xl border border-gray-200 bg-gray-50 px-5 py-16 text-center">
          <ShieldCheck className="w-10 h-10 text-gray-300 mx-auto mb-4" />
          <p className="text-sm text-gray-600 mb-1">No GSTR-2B data yet.</p>
          <p className="text-xs text-gray-400 mb-5">Pull the last 12 months of your inward supplies to start tracking ITC.</p>
          <button onClick={refresh} disabled={syncing}
            className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-60">
            {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
            Sync now
          </button>
        </div>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Kpi label="ITC available" value={inrCompact(kpis.totalItc)} sub={`over ${kpis.months} months`} Icon={ShieldCheck} accent />
            <Kpi label="Taxable value" value={inrCompact(kpis.taxable)} sub={`${kpis.invoiceCount} invoices`} Icon={TrendingUp} />
            <Kpi label="Suppliers" value={String(kpis.supplierCount)} sub="filing to you" Icon={Building2} />
            <Kpi label="ITC not available" value={inrCompact(kpis.itcUnavailable)} sub="flagged on 2B" Icon={ShieldAlert} />
          </div>

          {/* Trend + IMS */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-6">
            <div className="lg:col-span-2"><TrendChart data={trend} /></div>
            <div className="rounded-xl border border-gray-200 bg-white px-5 py-4">
              <h3 className="text-sm font-semibold text-gray-900">IMS status</h3>
              <p className="text-xs text-gray-400 mt-0.5 mb-4">Invoice Management System actions</p>
              <div className="space-y-2.5">
                {([
                  ["accepted", kpis.ims.accepted],
                  ["pending", kpis.ims.pending],
                  ["rejected", kpis.ims.rejected],
                  ["no_action", kpis.ims.noAction],
                ] as [ImsStatus, number][]).map(([s, n]) => (
                  <button key={s} onClick={() => { setTab("invoices"); setImsFilter(s) }}
                    className="w-full flex items-center justify-between group">
                    <ImsBadge status={s} />
                    <span className="text-sm font-semibold text-gray-900 group-hover:text-black">{n}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-1 mb-4 border-b border-gray-200">
            {([["invoices", "Invoices", FileText], ["suppliers", "Suppliers", Building2]] as [Tab, string, typeof FileText][]).map(([t, label, Icon]) => (
              <button key={t} onClick={() => setTab(t)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  tab === t ? "border-black text-gray-900" : "border-transparent text-gray-400 hover:text-gray-700"
                }`}>
                <Icon className="w-4 h-4" /> {label}
                <span className="text-xs text-gray-400">{t === "invoices" ? invoices.length : suppliers.length}</span>
              </button>
            ))}
          </div>

          {tab === "invoices" ? (
            <>
              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    value={search} onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search supplier, GSTIN or invoice no…"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-black/10 focus:border-gray-300"
                  />
                </div>
                <select value={period} onChange={(e) => setPeriod(e.target.value)}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-black/10">
                  <option value="all">All periods</option>
                  {periods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
                <select value={itcFilter} onChange={(e) => setItcFilter(e.target.value as ItcFilter)}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-black/10">
                  <option value="all">All ITC</option>
                  <option value="available">ITC available</option>
                  <option value="unavailable">Not available</option>
                </select>
                <select value={imsFilter} onChange={(e) => setImsFilter(e.target.value as ImsStatus | "all")}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-black/10">
                  <option value="all">All IMS</option>
                  <option value="accepted">Accepted</option>
                  <option value="pending">Pending</option>
                  <option value="rejected">Rejected</option>
                  <option value="no_action">No action</option>
                </select>
              </div>

              <p className="text-xs text-gray-400 mb-2">
                {filtered.length} invoice{filtered.length === 1 ? "" : "s"} · {inr(filteredTax)} tax
              </p>

              {/* Invoice table */}
              <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-100">
                        <th className="px-4 py-3">Supplier</th>
                        <th className="px-4 py-3">Invoice</th>
                        <SortableTh label="Date" active={sort.key === "date"} dir={sort.dir} onClick={() => toggleSort("date")} />
                        <SortableTh label="Taxable" active={sort.key === "taxable"} dir={sort.dir} onClick={() => toggleSort("taxable")} right />
                        <SortableTh label="Tax" active={sort.key === "tax"} dir={sort.dir} onClick={() => toggleSort("tax")} right />
                        <th className="px-4 py-3 text-center">ITC</th>
                        <th className="px-4 py-3 text-center">IMS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {filtered.slice(0, 500).map((i) => <InvoiceRow key={i.id} inv={i} />)}
                    </tbody>
                  </table>
                </div>
                {filtered.length === 0 && (
                  <div className="px-4 py-12 text-center text-sm text-gray-400">No invoices match these filters.</div>
                )}
                {filtered.length > 500 && (
                  <div className="px-4 py-3 text-center text-xs text-gray-400 border-t border-gray-100">
                    Showing first 500 of {filtered.length}. Narrow the filters to see more.
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Suppliers table */
            <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-100">
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3 text-right">Invoices</th>
                    <th className="px-4 py-3 text-right">Months</th>
                    <th className="px-4 py-3 text-right">ITC available</th>
                    <th className="px-4 py-3 text-right">Total tax</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {suppliers.map((s) => (
                    <tr key={s.gstin} className="hover:bg-gray-50/50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-900">{s.name}</p>
                        <p className="text-xs text-gray-400 font-mono">{s.gstin}</p>
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600">{s.invoiceCount}</td>
                      <td className="px-4 py-3 text-right text-gray-600">{s.periods}</td>
                      <td className="px-4 py-3 text-right font-medium text-gray-900">{inr(s.itcAvailable)}</td>
                      <td className="px-4 py-3 text-right text-gray-600">{inr(s.totalTax)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function SortableTh({ label, active, dir, onClick, right }: {
  label: string; active: boolean; dir: "asc" | "desc"; onClick: () => void; right?: boolean
}) {
  return (
    <th className={`px-4 py-3 ${right ? "text-right" : ""}`}>
      <button onClick={onClick} className={`inline-flex items-center gap-1 uppercase tracking-wide ${active ? "text-gray-900" : "hover:text-gray-700"} ${right ? "flex-row-reverse" : ""}`}>
        {label}
        <ArrowUpDown className={`w-3 h-3 ${active ? "text-gray-900" : "text-gray-300"}`} />
      </button>
    </th>
  )
}

function InvoiceRow({ inv }: { inv: CreditInvoice }) {
  return (
    <tr className="hover:bg-gray-50/50">
      <td className="px-4 py-3 max-w-[220px]">
        <p className="font-medium text-gray-900 truncate">{inv.supplierName}</p>
        <p className="text-xs text-gray-400 font-mono">{inv.supplierGstin}</p>
      </td>
      <td className="px-4 py-3">
        <p className="text-gray-900 truncate max-w-[160px]">{inv.invoiceNo}</p>
        <p className="text-xs text-gray-400">{inv.periodLabel}</p>
      </td>
      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{inv.invoiceDate}</td>
      <td className="px-4 py-3 text-right text-gray-600 whitespace-nowrap">{inr(inv.taxable)}</td>
      <td className="px-4 py-3 text-right font-medium text-gray-900 whitespace-nowrap">{inr(inv.totalTax)}</td>
      <td className="px-4 py-3 text-center">
        {inv.itcAvailable
          ? <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700"><CheckCircle2 className="w-3.5 h-3.5" /> Yes</span>
          : <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-400" title={inv.itcReason || undefined}><MinusCircle className="w-3.5 h-3.5" /> No</span>}
      </td>
      <td className="px-4 py-3 text-center"><ImsBadge status={inv.imsStatus} /></td>
    </tr>
  )
}
