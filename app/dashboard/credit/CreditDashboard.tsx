"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from "recharts"
import {
  Loader2, RefreshCcw, Search, ShieldCheck, ShieldAlert,
  FileText, Building2, ArrowUpDown, CheckCircle2, Clock, XCircle, MinusCircle,
  Wallet, AlertTriangle, ChevronRight, CalendarClock, History,
} from "lucide-react"
import type { CreditData, CreditInvoice, ImsStatus } from "@/lib/gst/invoices"
import type { CreditHistory, CreditMonth } from "@/lib/gst/credit-history"
import { inr, inrCompact } from "@/lib/format"
import {
  CARD_SHADOW, Card, StatTile, Reveal, CountUp,
} from "../_components/ui"

// ── formatters ──────────────────────────────────────────────────────────────
function fmtSynced(iso: string | null): string {
  if (!iso) return "never"
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })
}

// ── IMS status presentation ─────────────────────────────────────────────────
const IMS_META: Record<ImsStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  accepted:  { label: "Accepted", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", Icon: CheckCircle2 },
  pending:   { label: "Pending",  cls: "bg-amber-50 text-amber-700 border-amber-200",       Icon: Clock },
  rejected:  { label: "Rejected", cls: "bg-red-50 text-red-700 border-red-200",             Icon: XCircle },
  no_action: { label: "No action",cls: "bg-gray-50 text-gray-500 border-gray-200",          Icon: MinusCircle },
}

function ImsBadge({ status }: { status: ImsStatus }) {
  const m = IMS_META[status]
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${m.cls}`}>
      <m.Icon className="w-3 h-3" /> {m.label}
    </span>
  )
}

// ── trend chart ─────────────────────────────────────────────────────────────
function TrendChart({ data }: { data: CreditData["trend"] }) {
  return (
    <div className="h-full rounded-2xl border border-gray-100 bg-white px-5 py-4" style={{ boxShadow: CARD_SHADOW }}>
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
type Tab = "history" | "invoices" | "suppliers"
type ItcFilter = "all" | "available" | "unavailable"
type SortKey = "date" | "tax" | "taxable"

export default function CreditDashboard({ data, history, gstin, demo = false }: { data: CreditData; history: CreditHistory; gstin: string | null; demo?: boolean }) {
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("history")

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
      <Reveal>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4 mb-6">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-gray-900">Input tax credit</h1>
            <p className="text-sm text-gray-500 mt-1">
              {gstin && <span className="font-medium text-gray-700">{gstin}</span>}
              {gstin && " · "}{kpis.months} months of GSTR-2B · synced {fmtSynced(data.lastSynced)}
            </p>
          </div>
          {!demo && (
            <button
              onClick={refresh}
              disabled={syncing}
              className="inline-flex w-full sm:w-auto flex-shrink-0 items-center justify-center sm:justify-start gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-all hover:-translate-y-0.5 hover:border-gray-300 hover:text-gray-900 disabled:opacity-60 disabled:hover:translate-y-0"
              style={{ boxShadow: CARD_SHADOW }}
            >
              {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
              {syncing ? "Syncing…" : "Sync"}
            </button>
          )}
        </div>
      </Reveal>

      {error && (
        <Reveal>
          <div className="mb-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <ShieldAlert className="w-4 h-4 mt-0.5 flex-shrink-0" /><span>{error}</span>
          </div>
        </Reveal>
      )}

      {!hasData ? (
        <Reveal delay={80}>
          <Card className="px-5 py-16 text-center">
            <ShieldCheck className="w-10 h-10 text-gray-300 mx-auto mb-4" />
            <p className="text-sm font-medium text-gray-700 mb-1">No GSTR-2B data yet</p>
            <p className="text-xs text-gray-400 mb-5">Pull the last 12 months of your inward supplies to start tracking ITC.</p>
            <button onClick={refresh} disabled={syncing}
              className="inline-flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800 disabled:opacity-60">
              {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
              Sync now
            </button>
          </Card>
        </Reveal>
      ) : (
        <>
          {/* HERO — the page headline: total claimable credit, eased up via CountUp */}
          <Reveal delay={60}>
            <div
              className="relative overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-white px-5 py-5 sm:px-7 sm:py-6 mb-4"
              style={{ boxShadow: CARD_SHADOW }}
            >
              <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" aria-hidden="true" />
              <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-4">
                  <span className="relative mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-100 ring-1 ring-emerald-200/60">
                    <span className="pulse-ring absolute inset-0 rounded-2xl bg-emerald-400/30" aria-hidden="true" />
                    <Wallet className="relative h-6 w-6 text-emerald-600" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Claimable input credit</h2>
                    {/* SAME source + window as the tables below (getCreditData, last 12
                        months) — the hero previously read the 20-month 16(4) rollup
                        while its own caption described the 12-month figure, so the
                        headline never tallied with the invoices it sat above. */}
                    <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-4xl">
                      <CountUp value={kpis.totalItc} />
                    </p>
                    <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                      Available across {kpis.invoiceCount} invoices over the last {kpis.months} months of GSTR-2B.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </Reveal>

          {/* Section 16(4) deadline banner — the engagement driver */}
          {(() => {
            const d = history.deadlines.find((x) => !x.passed && x.unclaimed > 0)
            if (!d) return null
            const urgent = d.daysLeft <= 60
            return (
              <Reveal delay={120}>
                <div className={`mb-4 flex items-start gap-3 rounded-2xl border px-5 py-4 ${urgent ? "bg-amber-50 border-amber-200" : "bg-gray-50 border-gray-200"}`}>
                  <CalendarClock className={`w-5 h-5 mt-0.5 flex-shrink-0 ${urgent ? "text-amber-600" : "text-gray-400"}`} />
                  <div className="flex-1">
                    <p className={`text-sm font-semibold ${urgent ? "text-amber-900" : "text-gray-900"}`}>
                      {inr(d.unclaimed)} of ITC still unclaimed for FY {d.fy}
                    </p>
                    <p className={`text-sm mt-0.5 ${urgent ? "text-amber-700" : "text-gray-500"}`}>
                      Claim it before the Section 16(4) deadline on {fmtDate(d.date)} — {d.daysLeft} days left. After that it&apos;s permanently lost.
                    </p>
                  </div>
                </div>
              </Reveal>
            )
          })()}

          {/* Pillars. "Claimed" is the 12-month current window so it sits directly
              beside the 12-month claimable hero (Claimed ≤ Claimable, and both agree
              with My-GST). "At risk" / "Lost" stay on the wider 16(4) window — the law
              keeps old periods claimable past the 12-month browsing window. Captions
              say which span each figure uses. */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
            {([
              { label: "Claimed", value: inrCompact(history.currentClaimed), sub: "filed in GSTR-3B · last 12 months", icon: CheckCircle2, tone: "emerald" as const, d: 180 },
              { label: "At risk", value: `${history.approx ? "≈" : ""}${inrCompact(history.totals.atRisk)}`, sub: history.approx ? "unclaimed, still in time · estimate" : "unclaimed, still in time", icon: AlertTriangle, tone: "amber" as const, d: 240 },
              { label: "Lost", value: inrCompact(history.totals.lost), sub: "deadline passed", icon: ShieldAlert, tone: "gray" as const, d: 300 },
            ]).map((s) => (
              <Reveal key={s.label} delay={s.d}>
                <StatTile label={s.label} value={s.value} sub={s.sub} icon={s.icon} tone={s.tone} />
              </Reveal>
            ))}
          </div>

          {/* Trend + IMS */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-6">
            <Reveal delay={360} className="lg:col-span-2"><TrendChart data={trend} /></Reveal>
            <Reveal delay={420}>
              <div className="h-full rounded-2xl border border-gray-100 bg-white px-5 py-4" style={{ boxShadow: CARD_SHADOW }}>
                <h3 className="text-sm font-semibold text-gray-900">IMS status in your 2B</h3>
                <p className="text-xs text-gray-400 mt-0.5 mb-4">As recorded in your filed 2B — see the IMS tab for the live inbox</p>
                <div className="space-y-1.5">
                  {([
                    ["accepted", kpis.ims.accepted],
                    ["pending", kpis.ims.pending],
                    ["rejected", kpis.ims.rejected],
                    ["no_action", kpis.ims.noAction],
                  ] as [ImsStatus, number][]).map(([s, n]) => (
                    <button key={s} onClick={() => { setTab("invoices"); setImsFilter(s) }}
                      className="group flex w-full items-center justify-between rounded-lg px-2 py-1.5 -mx-2 transition-colors hover:bg-gray-50">
                      <ImsBadge status={s} />
                      <span className="text-sm font-semibold text-gray-900 tabular-nums">{n}</span>
                    </button>
                  ))}
                </div>
              </div>
            </Reveal>
          </div>

          {/* Tabs */}
          <Reveal delay={480}>
            <div className="flex items-center gap-1 mb-4 border-b border-gray-200 overflow-x-auto">
              {([["history", "Credit history", History, history.months.length], ["invoices", "Invoices", FileText, invoices.length], ["suppliers", "Suppliers", Building2, suppliers.length]] as [Tab, string, typeof FileText, number][]).map(([t, label, Icon, count]) => (
                <button key={t} onClick={() => setTab(t)}
                  className={`inline-flex items-center gap-2 whitespace-nowrap px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                    tab === t ? "border-gray-900 text-gray-900" : "border-transparent text-gray-400 hover:text-gray-700"
                  }`}>
                  <Icon className="w-4 h-4" /> {label}
                  <span className="text-xs text-gray-400 tabular-nums">{count}</span>
                </button>
              ))}
            </div>
          </Reveal>

          {tab === "history" ? (
            <CreditHistoryTable history={history} invoices={invoices} />
          ) : tab === "invoices" ? (
            <>
              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    value={search} onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search supplier, GSTIN or invoice no…"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-900/10 focus:border-gray-300"
                  />
                </div>
                <select value={period} onChange={(e) => setPeriod(e.target.value)}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900/10">
                  <option value="all">All periods</option>
                  {periods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
                <select value={itcFilter} onChange={(e) => setItcFilter(e.target.value as ItcFilter)}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900/10">
                  <option value="all">All ITC</option>
                  <option value="available">ITC available</option>
                  <option value="unavailable">Not available</option>
                </select>
                <select value={imsFilter} onChange={(e) => setImsFilter(e.target.value as ImsStatus | "all")}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900/10">
                  <option value="all">All IMS</option>
                  <option value="accepted">Accepted</option>
                  <option value="pending">Pending</option>
                  <option value="rejected">Rejected</option>
                  <option value="no_action">No action</option>
                </select>
              </div>

              <p className="text-xs text-gray-400 mb-2 tabular-nums">
                {filtered.length} invoice{filtered.length === 1 ? "" : "s"} · {inr(filteredTax)} tax
              </p>

              {/* Invoice table */}
              <div className="rounded-2xl border border-gray-100 bg-white overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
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
            <div className="rounded-2xl border border-gray-100 bg-white overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
              <div className="overflow-x-auto">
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
                      <tr
                        key={s.gstin}
                        className="hover:bg-gray-50/50"
                        data-ai-ref={`Supplier ${s.name} (${s.gstin}) — ${s.invoiceCount} invoice${s.invoiceCount === 1 ? "" : "s"} across ${s.periods} month${s.periods === 1 ? "" : "s"}, ITC available ${inr(s.itcAvailable)}, total tax ${inr(s.totalTax)}`}
                        title="Click to reference in Reakon AI"
                      >
                        <td className="px-4 py-3">
                          <p className="font-medium text-gray-900">{s.name}</p>
                          <p className="text-xs text-gray-400 font-mono">{s.gstin}</p>
                        </td>
                        <td className="px-4 py-3 text-right text-gray-600 tabular-nums">{s.invoiceCount}</td>
                        <td className="px-4 py-3 text-right text-gray-600 tabular-nums">{s.periods}</td>
                        <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">{inr(s.itcAvailable)}</td>
                        <td className="px-4 py-3 text-right text-gray-600 tabular-nums">{inr(s.totalTax)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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

// ── A4: monthly Claimable vs Claimed history ────────────────────────────────
type Range = "all" | "6" | "3"

function CreditHistoryTable({ history, invoices }: { history: CreditHistory; invoices: CreditInvoice[] }) {
  const [range, setRange] = useState<Range>("all")
  const [open, setOpen] = useState<Set<string>>(new Set())

  const months = useMemo(() => {
    if (range === "all") return history.months
    return history.months.slice(0, Number(range))
  }, [history.months, range])

  function toggle(period: string) {
    setOpen((s) => {
      const n = new Set(s)
      n.has(period) ? n.delete(period) : n.add(period)
      return n
    })
  }

  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 mb-3">
        <p className="text-xs text-gray-400">
          Claimable from GSTR-2B · Claimed from GSTR-3B Table 4 · expand a row for invoices
        </p>
        <div className="inline-flex self-start sm:self-auto flex-shrink-0 rounded-lg border border-gray-200 overflow-hidden text-xs">
          {(["3", "6", "all"] as Range[]).map((r) => (
            <button key={r} onClick={() => setRange(r)}
              className={`px-3 py-1.5 font-medium transition-colors ${range === r ? "bg-gray-900 text-white" : "bg-white text-gray-500 hover:text-gray-900"}`}>
              {r === "all" ? "All" : `${r}M`}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-gray-100 bg-white overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-100">
                <th className="px-4 py-3">Period</th>
                <th className="px-4 py-3 text-right">Claimable</th>
                <th className="px-4 py-3 text-right">Claimed</th>
                <th className="px-4 py-3 text-right">At risk</th>
                <th className="px-4 py-3 text-right">Lost</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {months.filter((m) => !m.notSynced).map((m) => {
                const isOpen = open.has(m.period)
                const periodInvoices = isOpen ? invoices.filter((i) => i.period === m.period) : []
                return (
                  <FragmentRow key={m.period} m={m} isOpen={isOpen} onToggle={() => toggle(m.period)} periodInvoices={periodInvoices} />
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-gray-400 mt-3 leading-relaxed">
        <span className="font-medium text-gray-500">At risk</span> is ITC available on your 2B but not yet reflected as claimed in 3B, still within the Section 16(4) window.
        <span className="font-medium text-gray-500"> Lost</span> is unclaimed ITC whose deadline has passed. Vendor-payment (Rule 37, 180-day) reversal tracking arrives with bill reconciliation.
      </p>
    </>
  )
}

function FragmentRow({ m, isOpen, onToggle, periodInvoices }: {
  m: CreditMonth; isOpen: boolean; onToggle: () => void; periodInvoices: CreditInvoice[]
}) {
  const aiRef = `Credit month ${m.label} (FY ${m.fy}) — claimable ${inr(m.claimable)}, claimed ${m.claimed === null ? "not filed" : inr(m.claimed)}${m.atRisk > 0 ? `, ${inr(m.atRisk)} at risk` : ""}${m.lost > 0 ? `, ${inr(m.lost)} lost` : ""}, ${m.status === "filed" ? "filed" : "pending"}`
  return (
    <>
      <tr className="hover:bg-gray-50/50 cursor-pointer" onClick={onToggle} data-ai-ref={aiRef} title="Click to reference in Reakon AI">
        <td className="px-4 py-3">
          <p className="font-medium text-gray-900">{m.label}</p>
          <p className="text-xs text-gray-400">FY {m.fy}</p>
        </td>
        <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">{inr(m.claimable)}</td>
        <td className="px-4 py-3 text-right text-gray-600 tabular-nums">{m.claimed === null ? <span className="text-gray-300">—</span> : inr(m.claimed)}</td>
        <td className="px-4 py-3 text-right tabular-nums">{m.atRisk > 0 ? <span className="font-medium text-amber-700">{inr(m.atRisk)}</span> : <span className="text-gray-300">—</span>}</td>
        <td className="px-4 py-3 text-right tabular-nums">{m.lost > 0 ? <span className="font-medium text-red-700">{inr(m.lost)}</span> : <span className="text-gray-300">—</span>}</td>
        <td className="px-4 py-3 text-center">
          {m.status === "filed"
            ? <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> Filed</span>
            : <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700"><Clock className="w-3.5 h-3.5" /> Pending</span>}
        </td>
        <td className="px-4 py-3 text-gray-300">
          <ChevronRight className={`w-4 h-4 transition-transform ${isOpen ? "rotate-90" : ""}`} />
        </td>
      </tr>
      {isOpen && (
        <tr className="bg-gray-50/40">
          <td colSpan={7} className="px-4 py-3">
            <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-medium text-gray-400 uppercase tracking-wide border-b border-gray-100">
                    <th className="px-3 py-2">Supplier</th>
                    <th className="px-3 py-2">Invoice</th>
                    <th className="px-3 py-2 text-right">Tax</th>
                    <th className="px-3 py-2 text-center">ITC</th>
                    <th className="px-3 py-2 text-center">IMS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {periodInvoices.map((i) => (
                    <tr
                      key={i.id}
                      data-ai-ref={`Invoice ${i.invoiceNo} from ${i.supplierName} (${i.supplierGstin}) dated ${i.invoiceDate}, tax ${inr(i.totalTax)}, ITC ${i.itcAvailable ? "available" : "not available"}, IMS ${IMS_META[i.imsStatus].label}`}
                      title="Click to reference in Reakon AI"
                    >
                      <td className="px-3 py-2"><p className="text-gray-900 truncate max-w-[200px]">{i.supplierName}</p><p className="text-xs text-gray-400 font-mono">{i.supplierGstin}</p></td>
                      <td className="px-3 py-2 text-gray-600">{i.invoiceNo}<span className="text-gray-300"> · {i.invoiceDate}</span></td>
                      <td className="px-3 py-2 text-right text-gray-900 tabular-nums">{inr(i.totalTax)}</td>
                      <td className="px-3 py-2 text-center">{i.itcAvailable ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 inline" /> : <MinusCircle className="w-3.5 h-3.5 text-gray-300 inline" />}</td>
                      <td className="px-3 py-2 text-center"><ImsBadge status={i.imsStatus} /></td>
                    </tr>
                  ))}
                  {periodInvoices.length === 0 && (
                    <tr><td colSpan={5} className="px-3 py-4 text-center text-xs text-gray-400">No invoices in this period.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

function InvoiceRow({ inv }: { inv: CreditInvoice }) {
  const aiRef = `Credit invoice ${inv.invoiceNo} from ${inv.supplierName} (${inv.supplierGstin}) dated ${inv.invoiceDate} (${inv.periodLabel}), taxable ${inr(inv.taxable)}, tax ${inr(inv.totalTax)}, ITC ${inv.itcAvailable ? "available" : "not available"}, IMS ${IMS_META[inv.imsStatus].label}`
  return (
    <tr className="hover:bg-gray-50/50" data-ai-ref={aiRef} title="Click to reference in Reakon AI">
      <td className="px-4 py-3 max-w-[220px]">
        <p className="font-medium text-gray-900 truncate">{inv.supplierName}</p>
        <p className="text-xs text-gray-400 font-mono">{inv.supplierGstin}</p>
      </td>
      <td className="px-4 py-3">
        <p className="text-gray-900 truncate max-w-[160px]">{inv.invoiceNo}</p>
        <p className="text-xs text-gray-400">{inv.periodLabel}</p>
      </td>
      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{inv.invoiceDate}</td>
      <td className="px-4 py-3 text-right text-gray-600 whitespace-nowrap tabular-nums">{inr(inv.taxable)}</td>
      <td className="px-4 py-3 text-right font-medium text-gray-900 whitespace-nowrap tabular-nums">{inr(inv.totalTax)}</td>
      <td className="px-4 py-3 text-center">
        {inv.itcAvailable
          ? <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> Yes</span>
          : <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-400" title={inv.itcReason || undefined}><MinusCircle className="w-3.5 h-3.5" /> No</span>}
      </td>
      <td className="px-4 py-3 text-center"><ImsBadge status={inv.imsStatus} /></td>
    </tr>
  )
}
