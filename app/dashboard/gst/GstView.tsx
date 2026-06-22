"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts"
import {
  TrendingUp, Receipt, Wallet, ShoppingCart, CheckCircle2, AlertTriangle,
  ChevronDown, Landmark, ArrowRight, Info, Clock,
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
  wash: string   // faint diagonal category wash
  num: string    // number text color (category)
  credit?: boolean  // part of the can-claim / claimed "money" pair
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
    wash: "linear-gradient(135deg, rgba(16,185,129,0.06), transparent 55%)",
    num: "text-emerald-700",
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
    wash: "linear-gradient(135deg, rgba(99,102,241,0.06), transparent 55%)",
    num: "text-indigo-700",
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
    wash: "linear-gradient(135deg, rgba(245,158,11,0.08), transparent 55%)",
    num: "text-amber-700",
    credit: true,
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
    wash: "linear-gradient(135deg, rgba(14,165,233,0.07), transparent 55%)",
    num: "text-sky-700",
    credit: true,
  },
]

const CARD_SHADOW = "0 1px 2px rgba(0,0,0,0.04), 0 8px 24px -12px rgba(0,0,0,0.15)"
const CARD_SHADOW_POP = "0 1px 2px rgba(0,0,0,0.05), 0 14px 34px -10px rgba(245,158,11,0.32)"

export default function GstView({ returns, gstin, legalName, demo = false, demoInvoices }: {
  returns: GstReturns; gstin: string | null; legalName: string | null
  demo?: boolean; demoInvoices?: Record<string, MonthInvoices>
}) {
  const { months, latest, filingsComplete, filingsTracked, mismatches, lastSynced } = returns
  const allGood = mismatches.length === 0
  const [invoicesPeriod, setInvoicesPeriod] = useState<string | null>(null)
  const openMonth = months.find((m) => m.period === invoicesPeriod) ?? null

  // The money line: credit available (2B) vs claimed (3B). A positive gap is the
  // recoverable rupee — the whole pitch. Drives the hierarchy emphasis below.
  const recoverable = Math.max(0, Math.round((returns.totals.itcAvailable - returns.totals.itcClaimed) * 100) / 100)
  const showGap = recoverable > 1000  // ignore rounding-level gaps; emphasize only when material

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
          {allGood && filingsTracked > 0 && (
            <span className="inline-flex items-center gap-1 mt-2 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full">
              <CheckCircle2 className="w-3 h-3" /> GSTR-1 &amp; GSTR-3B consistent
            </span>
          )}
        </div>
        <div className="text-right">
          <p className="text-xs text-gray-400">Last read from the GST portal</p>
          <p className="text-sm font-medium text-gray-700">{fmtSynced(lastSynced)}</p>
        </div>
      </div>

      {/* Only surface a banner when something's actually wrong — a GSTR-1 vs 3B
          sales mismatch is a real notice risk. The "all good" case is just a chip. */}
      {!allGood && (
        <div
          className="rounded-2xl border border-amber-100 px-5 py-4 mb-6 flex items-start gap-4"
          style={{ background: "linear-gradient(90deg, #fffbeb, #ffffff 80%)" }}
        >
          <div className="mt-0.5 w-9 h-9 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-amber-900">
              {mismatches.length} month{mismatches.length > 1 ? "s" : ""} need a closer look
            </p>
            <p className="text-sm mt-1 leading-relaxed text-amber-800">
              In {mismatches.map((m) => m.label).join(", ")}, the sales you reported in GSTR-1 don&apos;t match GSTR-3B.
              A gap here is a common reason GST notices get sent — worth checking with your accountant.
            </p>
          </div>
        </div>
      )}

      {/* The four numbers that matter — last 12 months */}
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-3">The last 12 months at a glance</p>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        {PILLARS.map((p) => {
          const pop = !!p.credit && showGap
          return (
            <div
              key={p.key}
              className={`relative rounded-2xl px-5 py-4 overflow-hidden transition-shadow ${pop ? "ring-2 ring-amber-300" : ""}`}
              style={{ background: `${p.wash}, #ffffff`, boxShadow: pop ? CARD_SHADOW_POP : CARD_SHADOW }}
            >
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${p.tint}`}>
                  {p.ret}
                </span>
                <p.Icon className="w-4 h-4 text-gray-300" />
              </div>
              <p className={`text-2xl font-semibold mt-3 tabular-nums ${p.num}`}>{inrCompact(p.total(returns))}</p>
              <p className="text-sm font-medium text-gray-700 mt-1">{p.title}</p>
              <p className="text-xs text-gray-400 mt-0.5 leading-snug">{p.plain}</p>
            </div>
          )
        })}
      </div>

      {/* The money line — claimable vs claimed. The gap is the recoverable rupee. */}
      <div className="mb-8">
        {showGap ? (
          <div
            className="rounded-2xl px-5 py-4 flex items-center gap-4 ring-1 ring-amber-200"
            style={{ background: "linear-gradient(90deg, #fffbeb, #ffffff 75%)", boxShadow: CARD_SHADOW_POP }}
          >
            <div className="w-11 h-11 rounded-xl bg-amber-100 flex items-center justify-center flex-shrink-0">
              <Wallet className="w-5 h-5 text-amber-600" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs uppercase tracking-wide text-amber-700/80">Input credit still on the table</p>
              <p className="text-3xl font-semibold text-amber-700 tabular-nums leading-tight">{inr(recoverable)}</p>
              <p className="text-xs text-gray-500 mt-0.5">
                You had <span className="font-medium text-gray-700">{inrCompact(returns.totals.itcAvailable)}</span> available in GSTR-2B but claimed{" "}
                <span className="font-medium text-gray-700">{inrCompact(returns.totals.itcClaimed)}</span> in GSTR-3B. The gap is recoverable credit.
              </p>
            </div>
          </div>
        ) : (
          <div
            className="rounded-2xl px-5 py-3 flex items-center gap-3 ring-1 ring-emerald-100"
            style={{ background: "linear-gradient(90deg, #f0fdf4, #ffffff 75%)" }}
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <p className="text-sm text-emerald-800">
              You&apos;ve claimed all <span className="font-semibold">{inrCompact(returns.totals.itcClaimed)}</span> of your available input credit — nothing left on the table.
            </p>
          </div>
        )}
      </div>

      {/* Latest month spotlight */}
      {latest && <LatestMonth m={latest} onOpenInvoices={setInvoicesPeriod} />}

      {/* Trend */}
      {chart.length > 1 && (
        <div className="rounded-2xl border border-gray-100 shadow-sm bg-white p-5 mb-8">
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
      <div className="rounded-2xl border border-gray-100 shadow-sm bg-white overflow-hidden">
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
          preloaded={demo ? demoInvoices?.[invoicesPeriod] ?? null : null}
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
    <div className="rounded-2xl border border-gray-100 shadow-sm bg-gradient-to-br from-gray-50 to-white p-5 mb-8">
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
        style={{ background: "linear-gradient(180deg, #1a1a1a, #000000)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08), 0 1px 2px rgba(0,0,0,0.3)" }}
        className="mt-4 w-full inline-flex items-center justify-center gap-2 text-sm font-medium px-4 py-2.5 rounded-xl text-white transition hover:brightness-125"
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
type TabKey = "sales" | "purchases" | "uploads"

const TAB_META: Record<TabKey, {
  label: string; sub: string; Icon: typeof ArrowUpRight
  grad: string; chip: string; dot: string; strip: string; ring: string
}> = {
  sales:     { label: "Sales", sub: "GSTR-1 · what you sold", Icon: ArrowUpRight,
    grad: "from-emerald-500/15", chip: "bg-emerald-600 text-white", dot: "bg-emerald-500", strip: "bg-emerald-50/70", ring: "ring-emerald-500/20" },
  purchases: { label: "Purchases", sub: "GSTR-2B · what you bought", Icon: ArrowDownLeft,
    grad: "from-amber-500/15", chip: "bg-amber-600 text-white", dot: "bg-amber-500", strip: "bg-amber-50/70", ring: "ring-amber-500/20" },
  uploads:   { label: "Your uploads", sub: "Bills you sent on WhatsApp", Icon: Upload,
    grad: "from-sky-500/15", chip: "bg-sky-600 text-white", dot: "bg-sky-500", strip: "bg-sky-50/70", ring: "ring-sky-500/20" },
}

function InvoicesModal({ period, label, onClose, preloaded = null }: { period: string; label: string; onClose: () => void; preloaded?: MonthInvoices | null }) {
  const [data, setData] = useState<MonthInvoices | null>(preloaded)
  const [loading, setLoading] = useState(!preloaded)
  const [err, setErr] = useState<string | null>(null)
  const pickTab = (c: MonthInvoices["counts"]): TabKey =>
    c.sales >= c.purchases && c.sales >= c.uploads ? "sales" : c.purchases >= c.uploads ? "purchases" : "uploads"
  const [tab, setTab] = useState<TabKey>(preloaded ? pickTab(preloaded.counts) : "sales")
  const [shown, setShown] = useState(false)

  const close = useCallback(() => { setShown(false); window.setTimeout(onClose, 160) }, [onClose])

  useEffect(() => { setShown(true) }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [close])
  useEffect(() => {
    if (preloaded) return  // demo: data supplied directly, no API call
    let alive = true
    setLoading(true)
    fetch(`/api/gst/returns/${period}/invoices`)
      .then((r) => r.json())
      .then((d: MonthInvoices & { error?: string }) => {
        if (!alive) return
        if (d.error) { setErr(d.error); return }
        setData(d)
        setTab(pickTab(d.counts))
      })
      .catch(() => { if (alive) setErr("Could not load invoices.") })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [period, preloaded])

  const totals = useMemo(() => {
    if (!data) return null
    const s = data.sales.reduce((a, x) => ({ taxable: a.taxable + x.taxable, tax: a.tax + x.totalTax, value: a.value + x.invoiceValue }), { taxable: 0, tax: 0, value: 0 })
    const p = data.purchases.reduce((a, x) => ({ taxable: a.taxable + x.taxable, tax: a.tax + x.totalTax, avail: a.avail + (x.itcAvailable ? 1 : 0) }), { taxable: 0, tax: 0, avail: 0 })
    const u = data.uploads.reduce((a, x) => a + (x.total ?? 0), 0)
    return { s, p, u }
  }, [data])

  const meta = TAB_META[tab]

  // Headline stats for the active tab's summary strip.
  const strip: { label: string; value: string }[] =
    !data || !totals ? [] :
    tab === "sales" ? [
      { label: "Invoices", value: String(data.counts.sales) },
      { label: "Taxable", value: inrCompact(totals.s.taxable) },
      { label: "Tax collected", value: inrCompact(totals.s.tax) },
      { label: "Total value", value: inrCompact(totals.s.value) },
    ] : tab === "purchases" ? [
      { label: "Invoices", value: String(data.counts.purchases) },
      { label: "Taxable", value: inrCompact(totals.p.taxable) },
      { label: "Input tax", value: inrCompact(totals.p.tax) },
      { label: "Credit available", value: `${totals.p.avail}/${data.counts.purchases}` },
    ] : [
      { label: "Bills", value: String(data.counts.uploads) },
      { label: "Total value", value: inrCompact(totals.u) },
    ]

  return (
    <div
      onClick={close}
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm transition-opacity duration-200 ${shown ? "opacity-100" : "opacity-0"}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-white rounded-2xl w-full max-w-4xl max-h-[88vh] overflow-hidden flex flex-col shadow-2xl ring-1 ring-black/5 transition-all duration-200 ease-out ${shown ? "opacity-100 scale-100 translate-y-0" : "opacity-0 scale-95 translate-y-3"}`}
      >
        {/* header with tab-tinted gradient */}
        <div className={`relative px-6 pt-5 pb-4 bg-gradient-to-br ${meta.grad} to-transparent`}>
          <button onClick={close} className="absolute top-4 right-4 p-1.5 text-gray-400 hover:text-gray-900 rounded-lg hover:bg-white/70 transition-colors"><X className="w-5 h-5" /></button>
          <div className="flex items-center gap-2 text-[11px] font-medium text-gray-500 mb-1">
            <span className="inline-flex items-center gap-1.5"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>Live from the GST portal</span>
          </div>
          <h2 className="text-xl font-semibold text-gray-900">Invoices · {label}</h2>
          <p className="text-sm text-gray-500 mt-0.5">Every sale, purchase and uploaded bill for this month — in one place.</p>
        </div>

        {/* tabs */}
        <div className="flex gap-1.5 px-4 border-b border-gray-100">
          {(Object.keys(TAB_META) as TabKey[]).map((k) => {
            const m = TAB_META[k]; const active = tab === k; const n = data?.counts[k] ?? 0
            return (
              <button key={k} onClick={() => setTab(k)}
                className={`group inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  active ? "border-gray-900 text-gray-900" : "border-transparent text-gray-400 hover:text-gray-700"}`}>
                <m.Icon className="w-4 h-4" /> {m.label}
                <span className={`text-[11px] min-w-[18px] text-center px-1.5 py-0.5 rounded-full transition-colors ${active ? m.chip : "bg-gray-100 text-gray-500 group-hover:bg-gray-200"}`}>{n}</span>
              </button>
            )
          })}
        </div>

        {/* summary strip for the active tab */}
        {!loading && !err && data && (
          <div className={`flex flex-wrap items-stretch gap-px ${meta.strip}`}>
            {strip.map((s, i) => (
              <div key={i} className="flex-1 min-w-[90px] px-4 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-gray-400">{s.label}</p>
                <p className="text-base font-semibold text-gray-900 tabular-nums">{s.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* scrollable table area */}
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-24 gap-3"><Loader2 className="w-6 h-6 text-gray-300 animate-spin" /><p className="text-xs text-gray-400">Reading your invoices…</p></div>
          ) : err ? (
            <div className="flex flex-col items-center py-24 text-center"><AlertTriangle className="w-8 h-8 text-amber-400 mb-3" /><p className="text-sm text-gray-500">{err}</p></div>
          ) : !data ? null : tab === "sales" ? (
            <SalesTable rows={data.sales} t={totals?.s} />
          ) : tab === "purchases" ? (
            <PurchasesTable rows={data.purchases} t={totals?.p} />
          ) : (
            <UploadsTable rows={data.uploads} t={totals?.u} />
          )}
        </div>
      </div>
    </div>
  )
}

function EmptyTab({ icon: Icon, text }: { icon: typeof Receipt; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="w-12 h-12 rounded-full bg-gray-50 flex items-center justify-center mb-3"><Icon className="w-6 h-6 text-gray-300" /></div>
      <p className="text-sm text-gray-400 max-w-xs">{text}</p>
    </div>
  )
}

// Shared table chrome: sticky header, hover rows, tabular numerics.
function TableShell({ head, children, foot }: { head: React.ReactNode; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10">
            <tr className="text-[11px] uppercase tracking-wide text-gray-400 bg-gray-50/90 backdrop-blur border-b border-gray-100">{head}</tr>
          </thead>
          <tbody className="divide-y divide-gray-50">{children}</tbody>
          {foot && <tfoot className="bg-gray-50/80 border-t border-gray-200 font-semibold text-gray-900">{foot}</tfoot>}
        </table>
      </div>
    </div>
  )
}
const Th = ({ children, right }: { children: React.ReactNode; right?: boolean }) =>
  <th className={`px-4 py-2.5 font-medium ${right ? "text-right" : "text-left"}`}>{children}</th>
const Td = ({ children, right, mono, strong }: { children: React.ReactNode; right?: boolean; mono?: boolean; strong?: boolean }) =>
  <td className={`px-4 py-2.5 ${right ? "text-right tabular-nums" : ""} ${mono ? "font-mono text-xs" : ""} ${strong ? "font-semibold text-gray-900" : "text-gray-700"}`}>{children}</td>

function SalesTable({ rows, t }: { rows: SalesInvoice[]; t?: { taxable: number; tax: number; value: number } }) {
  if (rows.length === 0) return <EmptyTab icon={ArrowUpRight} text="No B2B sales invoices were filed in your GSTR-1 for this month." />
  return (
    <TableShell
      head={<><Th>Buyer GSTIN</Th><Th>Invoice</Th><Th>Date</Th><Th right>Taxable</Th><Th right>Tax</Th><Th right>Value</Th></>}
      foot={t && <tr><Td>Total · {rows.length}</Td><Td>{""}</Td><Td>{""}</Td><Td right>{inr(t.taxable)}</Td><Td right>{inr(t.tax)}</Td><Td right>{inr(t.value)}</Td></tr>}
    >
      {rows.map((r) => (
        <tr key={r.id} className="hover:bg-emerald-50/40 transition-colors">
          <Td mono>{r.buyerGstin || "—"}</Td>
          <Td>{r.invoiceNo || "—"}</Td>
          <Td>{r.invoiceDate || "—"}</Td>
          <Td right>{inr(r.taxable)}</Td>
          <Td right>{inr(r.totalTax)}</Td>
          <Td right strong>{inr(r.invoiceValue)}</Td>
        </tr>
      ))}
    </TableShell>
  )
}

function PurchasesTable({ rows, t }: { rows: CreditInvoice[]; t?: { taxable: number; tax: number; avail: number } }) {
  if (rows.length === 0) return <EmptyTab icon={ArrowDownLeft} text="No purchase invoices appeared in your GSTR-2B for this month." />
  return (
    <TableShell
      head={<><Th>Supplier</Th><Th>Invoice</Th><Th>Date</Th><Th right>Taxable</Th><Th right>Tax</Th><Th>Credit</Th></>}
      foot={t && <tr><Td>Total · {rows.length}</Td><Td>{""}</Td><Td>{""}</Td><Td right>{inr(t.taxable)}</Td><Td right>{inr(t.tax)}</Td><td className="px-4 py-2.5 text-xs font-medium text-gray-500">{t.avail}/{rows.length} available</td></tr>}
    >
      {rows.map((r) => (
        <tr key={r.id} className="hover:bg-amber-50/40 transition-colors">
          <td className="px-4 py-2.5">
            <span className="block max-w-[180px] truncate text-gray-900 font-medium">{r.supplierName}</span>
            <span className="block font-mono text-[11px] text-gray-400">{r.supplierGstin}</span>
          </td>
          <Td>{r.invoiceNo || "—"}</Td>
          <Td>{r.invoiceDate || "—"}</Td>
          <Td right>{inr(r.taxable)}</Td>
          <Td right>{inr(r.totalTax)}</Td>
          <td className="px-4 py-2.5">
            <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${
              r.itcAvailable ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>
              {r.itcAvailable ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
              {r.itcAvailable ? "Available" : "Blocked"}
            </span>
          </td>
        </tr>
      ))}
    </TableShell>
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

function UploadsTable({ rows, t }: { rows: UploadInvoice[]; t?: number }) {
  if (rows.length === 0) return <EmptyTab icon={Upload} text="No bills you sent on WhatsApp are dated to this month. Forward a bill to Reakon and it'll show up here." />
  return (
    <TableShell
      head={<><Th>Vendor</Th><Th>Invoice</Th><Th>Date</Th><Th right>Total</Th><Th>ITC status</Th></>}
      foot={t != null && <tr><Td>Total · {rows.length}</Td><Td>{""}</Td><Td>{""}</Td><Td right>{inr(t)}</Td><td className="px-4 py-2.5" /></tr>}
    >
      {rows.map((r) => {
        const itc = r.itcScenario ? UPLOAD_ITC[r.itcScenario] : null
        return (
          <tr key={r.id} className="hover:bg-sky-50/40 transition-colors">
            <Td><span className="block max-w-[200px] truncate text-gray-900 font-medium">{r.vendorName ?? "—"}</span></Td>
            <Td>{r.invoiceNo ?? "—"}</Td>
            <Td>{r.invoiceDate ?? "—"}</Td>
            <Td right strong>{r.total == null ? "—" : inr(r.total)}</Td>
            <td className="px-4 py-2.5">
              {itc
                ? <span className={`inline-flex text-[11px] font-medium px-2 py-0.5 rounded-full border ${itc.cls}`}>{itc.label}</span>
                : <span className="text-xs text-gray-400">Pending</span>}
            </td>
          </tr>
        )
      })}
    </TableShell>
  )
}
