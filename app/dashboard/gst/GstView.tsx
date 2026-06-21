"use client"

import { useEffect, useMemo, useState } from "react"
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts"
import {
  TrendingUp, Receipt, Wallet, ShoppingCart, CheckCircle2, AlertTriangle,
  ChevronDown, Landmark, ArrowRight, Info, ShieldCheck, Clock,
  X, Loader2, ArrowUpRight, ArrowDownLeft, Upload, ListChecks,
} from "lucide-react"
import type { GstReturns, GstMonth, MonthInvoices, SalesInvoice, UploadInvoice } from "@/lib/gst/returns"
import type { CreditInvoice } from "@/lib/gst/invoices"

// ── formatters ──────────────────────────────────────────────────────────────
const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n)

function inrCompact(n: number): string {
  const a = Math.abs(n)
  const s = n < 0 ? "-" : ""
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)}Cr`
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)}L`
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(1)}K`
  return `${s}₹${Math.round(a)}`
}

function fmtSynced(iso: string | null): string {
  if (!iso) return "never"
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

// ── the three pillars, in plain English ──────────────────────────────────────
type Pillar = {
  key: string
  title: string
  plain: string
  ret: string
  value: (m: GstMonth) => number | null
  total: (r: GstReturns) => number
  Icon: typeof Receipt
  tint: string
}

const PILLARS: Pillar[] = [
  {
    key: "sales",
    title: "What you sold",
    plain: "Sales you reported to the government",
    ret: "GSTR-1",
    value: (m) => m.sales?.taxable ?? null,
    total: (r) => r.totals.salesTaxable,
    Icon: Receipt,
    tint: "text-emerald-600 bg-emerald-50 border-emerald-200",
  },
  {
    key: "output",
    title: "Tax you collected",
    plain: "GST charged to your customers on those sales",
    ret: "GSTR-1",
    value: (m) => m.sales?.tax ?? null,
    total: (r) => r.totals.outputTax,
    Icon: Landmark,
    tint: "text-indigo-600 bg-indigo-50 border-indigo-200",
  },
  {
    key: "itcAvail",
    title: "Credit you can claim",
    plain: "Tax your suppliers already paid — yours to set off",
    ret: "GSTR-2B",
    value: (m) => m.purchases?.itcAvailable ?? null,
    total: (r) => r.totals.itcAvailable,
    Icon: Wallet,
    tint: "text-amber-600 bg-amber-50 border-amber-200",
  },
  {
    key: "itcClaimed",
    title: "Credit you claimed",
    plain: "ITC you actually took in your GSTR-3B",
    ret: "GSTR-3B",
    value: (m) => m.return3b?.claimedItc ?? null,
    total: (r) => r.totals.itcClaimed,
    Icon: ShoppingCart,
    tint: "text-sky-600 bg-sky-50 border-sky-200",
  },
]

export default function GstView({ returns, gstin, legalName }: {
  returns: GstReturns; gstin: string | null; legalName: string | null
}) {
  const { months, latest, filingsComplete, filingsTracked, mismatches, lastSynced } = returns
  const allGood = mismatches.length === 0
  const [invoicesPeriod, setInvoicesPeriod] = useState<string | null>(null)
  const openMonth = months.find((m) => m.period === invoicesPeriod) ?? null

  // Chart: sales (output) vs credit available, per month, oldest→newest.
  const chart = useMemo(
    () => [...months].reverse().map((m) => ({
      label: m.label.replace(" ", "\n"),
      Sales: m.sales?.taxable ?? 0,
      "Credit available": m.purchases?.itcAvailable ?? 0,
    })),
    [months],
  )

  return (
    <div>
      {/* Header */}
      <div className="flex items-start justify-between mb-6 gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">My GST</h1>
          <p className="text-sm text-gray-400 mt-1">
            {legalName ? `${legalName} · ` : ""}{gstin ?? ""}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-gray-400">Last read from the GST portal</p>
          <p className="text-sm font-medium text-gray-700">{fmtSynced(lastSynced)}</p>
        </div>
      </div>

      {/* Plain-English health banner */}
      <div className={`rounded-xl border px-5 py-4 mb-6 flex items-start gap-4 ${
        allGood ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"
      }`}>
        <div className={`mt-0.5 w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
          allGood ? "bg-emerald-100" : "bg-amber-100"
        }`}>
          {allGood ? <ShieldCheck className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-amber-600" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className={`text-sm font-semibold ${allGood ? "text-emerald-900" : "text-amber-900"}`}>
            {allGood
              ? "Your filings look consistent 👍"
              : `${mismatches.length} month${mismatches.length > 1 ? "s" : ""} need a closer look`}
          </p>
          <p className={`text-sm mt-1 leading-relaxed ${allGood ? "text-emerald-700" : "text-amber-800"}`}>
            {allGood
              ? `Across the last ${filingsTracked} month${filingsTracked > 1 ? "s" : ""} we read, the sales in your GSTR-1 match the sales in your GSTR-3B. That's exactly what the tax office wants to see.`
              : `In ${mismatches.map((m) => m.label).join(", ")}, the sales you reported in GSTR-1 don't match GSTR-3B. A gap here is a common reason GST notices get sent — worth checking with your accountant.`}
          </p>
        </div>
      </div>

      {/* The four numbers that matter — last 12 months */}
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-3">The last 12 months at a glance</p>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {PILLARS.map((p) => (
          <div key={p.key} className="rounded-xl border border-gray-200 bg-white px-5 py-4">
            <div className="flex items-center justify-between">
              <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${p.tint}`}>
                {p.ret}
              </span>
              <p.Icon className="w-4 h-4 text-gray-300" />
            </div>
            <p className="text-2xl font-semibold text-gray-900 mt-3">{inrCompact(p.total(returns))}</p>
            <p className="text-sm font-medium text-gray-700 mt-1">{p.title}</p>
            <p className="text-xs text-gray-400 mt-0.5 leading-snug">{p.plain}</p>
          </div>
        ))}
      </div>

      {/* Latest month spotlight */}
      {latest && <LatestMonth m={latest} onOpenInvoices={setInvoicesPeriod} />}

      {/* Trend */}
      {chart.length > 1 && (
        <div className="rounded-xl border border-gray-200 bg-white p-5 mb-8">
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp className="w-4 h-4 text-gray-400" />
            <h2 className="text-sm font-semibold text-gray-900">Sales vs. credit, month by month</h2>
          </div>
          <p className="text-xs text-gray-400 mb-4">
            Green is what you sold; amber is the tax credit waiting for you on your purchases.
          </p>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={chart} margin={{ top: 4, right: 8, left: 8, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f1f1" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} interval={0} />
              <YAxis tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} tickFormatter={(v) => inrCompact(Number(v))} width={56} />
              <Tooltip
                cursor={{ fill: "#fafafa" }}
                formatter={(v: number) => inr(Number(v))}
                contentStyle={{ borderRadius: 12, border: "1px solid #eee", fontSize: 12 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" />
              <Bar dataKey="Sales" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={28} />
              <Bar dataKey="Credit available" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Month-by-month filings */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-gray-900">Your returns, month by month</h2>
        <p className="text-xs text-gray-400">{filingsComplete} of {filingsTracked} months fully filed</p>
      </div>
      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        {months.map((m, i) => (
          <MonthRow key={m.period} m={m} last={i === months.length - 1} onOpenInvoices={setInvoicesPeriod} />
        ))}
      </div>

      <p className="mt-4 text-xs text-gray-400 flex items-center gap-1.5">
        <Info className="w-3.5 h-3.5" />
        Read straight from the government GST portal. Reakon never files or changes anything without you.
      </p>

      {invoicesPeriod && (
        <InvoicesModal
          period={invoicesPeriod}
          label={openMonth?.label ?? periodToLabel(invoicesPeriod)}
          onClose={() => setInvoicesPeriod(null)}
        />
      )}
    </div>
  )
}

function periodToLabel(p: string): string {
  const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
  return /^\d{6}$/.test(p) ? `${M[Number(p.slice(0,2)) - 1] ?? p.slice(0,2)} ${p.slice(2)}` : p
}

// ── latest month spotlight ────────────────────────────────────────────────────
function LatestMonth({ m, onOpenInvoices }: { m: GstMonth; onOpenInvoices: (p: string) => void }) {
  const recon = m.recon
  return (
    <div className="rounded-xl border border-gray-200 bg-gradient-to-br from-gray-50 to-white p-5 mb-8">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-gray-900">Latest month — {m.label}</h2>
        <FiledChips m={m} />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-gray-100 rounded-lg overflow-hidden">
        <Stat label="Sales reported" value={m.sales ? inr(m.sales.taxable) : "—"} sub="GSTR-1" />
        <Stat label="Tax collected" value={m.sales ? inr(m.sales.tax) : "—"} sub="on your sales" />
        <Stat label="Credit available" value={m.purchases ? inr(m.purchases.itcAvailable) : "—"} sub={m.purchases ? `${m.purchases.docs} bills · ${m.purchases.suppliers} suppliers` : "GSTR-2B"} />
        <Stat label="Credit claimed" value={m.return3b ? inr(m.return3b.claimedItc) : "—"} sub="GSTR-3B" />
      </div>
      {recon?.comparable && (
        <div className={`mt-3 flex items-center gap-2 text-xs font-medium ${recon.match ? "text-emerald-700" : "text-amber-700"}`}>
          {recon.match
            ? <><CheckCircle2 className="w-3.5 h-3.5" /> GSTR-1 and GSTR-3B sales agree.</>
            : <><AlertTriangle className="w-3.5 h-3.5" /> GSTR-1 and GSTR-3B sales differ by {inr(Math.abs(recon.taxableDiff))} — worth a check.</>}
        </div>
      )}
      <button
        onClick={() => onOpenInvoices(m.period)}
        className="mt-4 w-full inline-flex items-center justify-center gap-2 text-sm font-medium px-4 py-2.5 rounded-lg bg-black text-white hover:bg-gray-800 transition-colors"
      >
        <ListChecks className="w-4 h-4" /> View every invoice for {m.label}
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="bg-white px-4 py-3">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="text-lg font-semibold text-gray-900 mt-0.5">{value}</p>
      <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>
    </div>
  )
}

// ── filed status chips ────────────────────────────────────────────────────────
function FiledChips({ m }: { m: GstMonth }) {
  const items: { label: string; ok: boolean }[] = [
    { label: "GSTR-1", ok: !!m.sales?.filed },
    { label: "GSTR-3B", ok: !!m.return3b?.filed },
    { label: "GSTR-2B", ok: !!m.purchases },
  ]
  return (
    <div className="flex items-center gap-1.5">
      {items.map((it) => (
        <span key={it.label}
          title={it.label === "GSTR-2B" ? (it.ok ? "Available" : "Not generated yet") : (it.ok ? "Filed" : "Not filed yet")}
          className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${
            it.ok ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-gray-50 text-gray-400 border-gray-200"
          }`}>
          {it.ok ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
          {it.label}
        </span>
      ))}
    </div>
  )
}

// ── expandable month row ──────────────────────────────────────────────────────
function MonthRow({ m, last, onOpenInvoices }: { m: GstMonth; last: boolean; onOpenInvoices: (p: string) => void }) {
  const [open, setOpen] = useState(false)
  const mismatch = m.recon?.comparable && !m.recon.match
  return (
    <div className={last ? "" : "border-b border-gray-50"}>
      <button onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-4 px-4 py-3 hover:bg-gray-50/60 transition-colors text-left">
        <ChevronDown className={`w-4 h-4 text-gray-300 flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
        <div className="w-24 flex-shrink-0">
          <p className="text-sm font-medium text-gray-900">{m.label}</p>
          <p className="text-[11px] text-gray-400">FY {m.fy}</p>
        </div>
        <div className="hidden sm:block flex-1 min-w-0">
          <p className="text-xs text-gray-400">Sales</p>
          <p className="text-sm text-gray-700">{m.sales ? inrCompact(m.sales.taxable) : "—"}</p>
        </div>
        <div className="hidden md:block flex-1 min-w-0">
          <p className="text-xs text-gray-400">Credit available</p>
          <p className="text-sm text-gray-700">{m.purchases ? inrCompact(m.purchases.itcAvailable) : "—"}</p>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {mismatch && <AlertTriangle className="w-4 h-4 text-amber-500" />}
          <FiledChips m={m} />
        </div>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-1 bg-gray-50/40">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Detail title="Sales (GSTR-1)" rows={[
              ["Taxable value", m.sales ? inr(m.sales.taxable) : "—"],
              ["Tax collected", m.sales ? inr(m.sales.tax) : "—"],
              ["Invoices", m.sales ? String(m.sales.records) : "—"],
            ]} />
            <Detail title="Tax settled (GSTR-3B)" rows={[
              ["Sales declared", m.return3b ? inr(m.return3b.outwardTaxable) : "—"],
              ["Output tax", m.return3b ? inr(m.return3b.outwardTax) : "—"],
              ["ITC claimed", m.return3b ? inr(m.return3b.claimedItc) : "—"],
            ]} />
            <Detail title="Purchases (GSTR-2B)" rows={[
              ["Credit available", m.purchases ? inr(m.purchases.itcAvailable) : "—"],
              ["Credit blocked", m.purchases ? inr(m.purchases.itcUnavailable) : "—"],
              ["Bills · suppliers", m.purchases ? `${m.purchases.docs} · ${m.purchases.suppliers}` : "—"],
            ]} />
          </div>
          {m.recon?.comparable && (
            <div className={`mt-3 rounded-lg px-3 py-2 text-xs flex items-center gap-2 ${
              m.recon.match ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"
            }`}>
              {m.recon.match
                ? <><CheckCircle2 className="w-4 h-4" /> Your GSTR-1 sales match your GSTR-3B sales for this month.</>
                : <><AlertTriangle className="w-4 h-4" /> GSTR-1 shows {inr(m.sales!.taxable)} of sales but GSTR-3B shows {inr(m.return3b!.outwardTaxable)} — a gap of {inr(Math.abs(m.recon.taxableDiff))}. This is the kind of mismatch that can trigger a GST notice.</>}
            </div>
          )}
          <button
            onClick={() => onOpenInvoices(m.period)}
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50 transition-colors"
          >
            <ListChecks className="w-3.5 h-3.5" /> View every invoice for {m.label}
          </button>
        </div>
      )}
    </div>
  )
}

function Detail({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-2">{title}</p>
      <dl className="space-y-1.5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between text-xs">
            <dt className="text-gray-500">{k}</dt>
            <dd className="font-medium text-gray-800">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

// ── month drill-down modal: every invoice for one period ──────────────────────
function InvoicesModal({ period, label, onClose }: { period: string; label: string; onClose: () => void }) {
  const [data, setData] = useState<MonthInvoices | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [tab, setTab] = useState<"sales" | "purchases" | "uploads">("sales")

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    let alive = true
    fetch(`/api/gst/returns/${period}/invoices`)
      .then((r) => r.json())
      .then((d: MonthInvoices & { error?: string }) => {
        if (!alive) return
        if (d.error) { setErr(d.error); return }
        setData(d)
        const c = d.counts
        setTab(c.sales >= c.purchases && c.sales >= c.uploads ? "sales" : c.purchases >= c.uploads ? "purchases" : "uploads")
      })
      .catch(() => { if (alive) setErr("Could not load invoices.") })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false; window.removeEventListener("keydown", onKey) }
  }, [period, onClose])

  const tabs = [
    { key: "sales" as const, label: "Sales", Icon: ArrowUpRight, n: data?.counts.sales ?? 0 },
    { key: "purchases" as const, label: "Purchases", Icon: ArrowDownLeft, n: data?.counts.purchases ?? 0 },
    { key: "uploads" as const, label: "Your uploads", Icon: Upload, n: data?.counts.uploads ?? 0 },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[88vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-semibold text-gray-900">Invoices — {label}</h2>
            <p className="text-xs text-gray-400 mt-0.5">Your sales, purchases, and uploaded bills for this month</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex gap-1 px-4 pt-3 border-b border-gray-100">
          {tabs.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-t-lg border-b-2 -mb-px transition-colors ${
                tab === t.key ? "border-black text-gray-900" : "border-transparent text-gray-400 hover:text-gray-700"}`}>
              <t.Icon className="w-4 h-4" /> {t.label}
              <span className={`text-[11px] px-1.5 py-0.5 rounded-full ${tab === t.key ? "bg-black text-white" : "bg-gray-100 text-gray-500"}`}>{t.n}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 text-gray-300 animate-spin" /></div>
          ) : err ? (
            <div className="flex flex-col items-center py-20 text-center"><AlertTriangle className="w-8 h-8 text-amber-400 mb-3" /><p className="text-sm text-gray-500">{err}</p></div>
          ) : !data ? null : tab === "sales" ? (
            <SalesTable rows={data.sales} />
          ) : tab === "purchases" ? (
            <PurchasesTable rows={data.purchases} />
          ) : (
            <UploadsTable rows={data.uploads} />
          )}
        </div>
      </div>
    </div>
  )
}

function EmptyTab({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <Receipt className="w-9 h-9 text-gray-200 mb-3" />
      <p className="text-sm text-gray-400">{text}</p>
    </div>
  )
}

const Th = ({ children, right }: { children: React.ReactNode; right?: boolean }) =>
  <th className={`px-3 py-2 font-medium ${right ? "text-right" : "text-left"}`}>{children}</th>
const Td = ({ children, right, mono, strong }: { children: React.ReactNode; right?: boolean; mono?: boolean; strong?: boolean }) =>
  <td className={`px-3 py-2 ${right ? "text-right" : ""} ${mono ? "font-mono text-xs" : ""} ${strong ? "font-semibold text-gray-900" : "text-gray-700"}`}>{children}</td>

function SalesTable({ rows }: { rows: SalesInvoice[] }) {
  if (rows.length === 0) return <EmptyTab text="No B2B sales invoices filed for this month." />
  return (
    <div className="rounded-lg border border-gray-200 overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-gray-500 border-b border-gray-100 bg-gray-50/60">
          <Th>Buyer GSTIN</Th><Th>Invoice</Th><Th>Date</Th><Th right>Taxable</Th><Th right>Tax</Th><Th right>Value</Th>
        </tr></thead>
        <tbody className="divide-y divide-gray-50">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-gray-50/50">
              <Td mono>{r.buyerGstin || "—"}</Td>
              <Td>{r.invoiceNo || "—"}</Td>
              <Td>{r.invoiceDate || "—"}</Td>
              <Td right>{inr(r.taxable)}</Td>
              <Td right>{inr(r.totalTax)}</Td>
              <Td right strong>{inr(r.invoiceValue)}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PurchasesTable({ rows }: { rows: CreditInvoice[] }) {
  if (rows.length === 0) return <EmptyTab text="No purchase invoices in your GSTR-2B for this month." />
  return (
    <div className="rounded-lg border border-gray-200 overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-gray-500 border-b border-gray-100 bg-gray-50/60">
          <Th>Supplier</Th><Th>Invoice</Th><Th>Date</Th><Th right>Taxable</Th><Th right>Tax</Th><Th>Credit</Th>
        </tr></thead>
        <tbody className="divide-y divide-gray-50">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-gray-50/50">
              <Td><span className="block max-w-[180px] truncate text-gray-900">{r.supplierName}</span><span className="block font-mono text-[11px] text-gray-400">{r.supplierGstin}</span></Td>
              <Td>{r.invoiceNo || "—"}</Td>
              <Td>{r.invoiceDate || "—"}</Td>
              <Td right>{inr(r.taxable)}</Td>
              <Td right>{inr(r.totalTax)}</Td>
              <td className="px-3 py-2">
                <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                  r.itcAvailable ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                  {r.itcAvailable ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                  {r.itcAvailable ? "Available" : "Blocked"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const UPLOAD_ITC: Record<string, { label: string; cls: string }> = {
  blocked: { label: "Blocked", cls: "bg-red-50 text-red-700 border-red-200" },
  claimable_pending_connector: { label: "Claimable", cls: "bg-green-50 text-green-700 border-green-200" },
  reverse_charge: { label: "RCM", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  invalid_gstin: { label: "At risk", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  cancelled_gstin: { label: "At risk", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  duplicate: { label: "Duplicate", cls: "bg-gray-50 text-gray-500 border-gray-200" },
}

function UploadsTable({ rows }: { rows: UploadInvoice[] }) {
  if (rows.length === 0) return <EmptyTab text="No bills you sent on WhatsApp are dated to this month." />
  return (
    <div className="rounded-lg border border-gray-200 overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-gray-500 border-b border-gray-100 bg-gray-50/60">
          <Th>Vendor</Th><Th>Invoice</Th><Th>Date</Th><Th right>Total</Th><Th>ITC status</Th>
        </tr></thead>
        <tbody className="divide-y divide-gray-50">
          {rows.map((r) => {
            const itc = r.itcScenario ? UPLOAD_ITC[r.itcScenario] : null
            return (
              <tr key={r.id} className="hover:bg-gray-50/50">
                <Td><span className="block max-w-[200px] truncate text-gray-900">{r.vendorName ?? "—"}</span></Td>
                <Td>{r.invoiceNo ?? "—"}</Td>
                <Td>{r.invoiceDate ?? "—"}</Td>
                <Td right strong>{r.total == null ? "—" : inr(r.total)}</Td>
                <td className="px-3 py-2">
                  {itc
                    ? <span className={`inline-flex text-[11px] font-medium px-2 py-0.5 rounded-full border ${itc.cls}`}>{itc.label}</span>
                    : <span className="text-xs text-gray-400">Pending</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
