"use client"

import { useMemo, useState } from "react"
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts"
import {
  TrendingUp, Receipt, Wallet, ShoppingCart, CheckCircle2, AlertTriangle,
  ChevronDown, Landmark, ArrowRight, Info, ShieldCheck, Clock,
} from "lucide-react"
import type { GstReturns, GstMonth } from "@/lib/gst/returns"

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
      {latest && <LatestMonth m={latest} />}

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
          <MonthRow key={m.period} m={m} last={i === months.length - 1} />
        ))}
      </div>

      <p className="mt-4 text-xs text-gray-400 flex items-center gap-1.5">
        <Info className="w-3.5 h-3.5" />
        Read straight from the government GST portal. Reakon never files or changes anything without you.
      </p>
    </div>
  )
}

// ── latest month spotlight ────────────────────────────────────────────────────
function LatestMonth({ m }: { m: GstMonth }) {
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
function MonthRow({ m, last }: { m: GstMonth; last: boolean }) {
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
