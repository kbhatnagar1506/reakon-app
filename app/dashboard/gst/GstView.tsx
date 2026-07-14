"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts"
import {
  Receipt, Wallet, ShoppingCart, CheckCircle2, AlertTriangle,
  ChevronDown, Landmark, ArrowRight, Info, Clock,
  X, Loader2, ArrowUpRight, ArrowDownLeft, Upload, ListChecks,
} from "lucide-react"
import type { GstReturns, GstMonth, MonthInvoices, SalesInvoice, UploadInvoice } from "@/lib/gst/returns"
import type { CreditInvoice } from "@/lib/gst/invoices"
import { inr, inrCompact } from "@/lib/format"
import {
  Reveal, Card, StatTile, SectionHead, GradientPanel, CountUp,
  CARD_SHADOW as KIT_CARD_SHADOW,
} from "../_components/ui"

// ── formatters ──────────────────────────────────────────────────────────────
function fmtSynced(iso: string | null): string {
  if (!iso) return "never"
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

// ── the four pillars, in plain English ────────────────────────────────────────
type PillarTone = "emerald" | "blue" | "amber" | "gray"
type Pillar = {
  key: string
  title: string
  plain: string
  ret: string
  value: (m: GstMonth) => number | null
  total: (r: GstReturns) => number
  Icon: typeof Receipt
  tone: PillarTone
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
    tone: "emerald",
  },
  {
    key: "output",
    title: "Tax you collected",
    plain: "GST charged to your customers on those sales",
    ret: "GSTR-1",
    value: (m) => m.sales?.tax ?? null,
    total: (r) => r.totals.outputTax,
    Icon: Landmark,
    tone: "blue",
  },
  {
    key: "itcAvail",
    title: "Credit you can claim",
    plain: "Tax your suppliers already paid — yours to set off",
    ret: "GSTR-2B",
    value: (m) => m.purchases?.itcAvailable ?? null,
    total: (r) => r.totals.itcAvailable,
    Icon: Wallet,
    tone: "amber",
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
    tone: "blue",
    credit: true,
  },
]

export default function GstView({ returns, gstin, legalName, demo = false, demoInvoices }: {
  returns: GstReturns; gstin: string | null; legalName: string | null
  demo?: boolean; demoInvoices?: Record<string, MonthInvoices>
}) {
  const { months, latest, filingsComplete, filingsTracked, mismatches, lastSynced } = returns
  const allGood = mismatches.length === 0
  const [invoicesPeriod, setInvoicesPeriod] = useState<string | null>(null)
  const openMonth = months.find((m) => m.period === invoicesPeriod) ?? null

  // The money line: the FILED-3B gap — per-period max(0, 2B available − 3B claimed),
  // counting ONLY periods with a FILED 3B whose Section 16(4) deadline hasn't passed
  // (computed in returns.ts). A subset of the Overview's "Recoverable now", scoped to
  // filed months — NOT the raw itcAvailable − itcClaimed gap, which would inflate the
  // figure with not-yet-filed periods.
  const recoverable = Math.max(0, returns.totals.filedGapRecoverable)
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
      <Reveal>
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-gray-900">My GST</h1>
            <p className="mt-1 text-sm text-gray-500">
              {legalName ? `${legalName} · ` : ""}{gstin ?? "Returns and filing, in plain English"}
            </p>
            {allGood && filingsTracked > 0 && (
              <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="h-3 w-3" /> GSTR-1 &amp; GSTR-3B consistent
              </span>
            )}
          </div>
          <div className="text-left sm:flex-shrink-0 sm:text-right">
            <p className="flex items-center gap-1.5 text-xs text-gray-400 sm:justify-end">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              Last read from the GST portal
            </p>
            <p className="mt-0.5 text-sm font-medium text-gray-700">{fmtSynced(lastSynced)}</p>
          </div>
        </div>
      </Reveal>

      {/* The recoverable hero — the page's headline figure. Emerald when there's
          credit to recover (money that's yours); calm emerald when fully claimed.
          The recoverable rupee is the single CountUp figure on the page. */}
      <Reveal delay={60}>
        <div className="mb-8">
          {showGap ? (
            <GradientPanel tone="emerald" icon={Wallet}>
              <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Input credit still on the table</p>
              <p className="mt-1 text-3xl font-semibold leading-tight tracking-tight text-emerald-900 tabular-nums sm:text-4xl">
                <CountUp value={recoverable} />
              </p>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-emerald-800/90">
                You had <span className="font-semibold">{inrCompact(returns.totals.itcAvailable)}</span> available in GSTR-2B but claimed{" "}
                <span className="font-semibold">{inrCompact(returns.totals.itcClaimed)}</span> in GSTR-3B. The gap is recoverable credit.
              </p>
            </GradientPanel>
          ) : (
            <GradientPanel tone="emerald" icon={CheckCircle2}>
              <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Nothing left on the table</p>
              <p className="mt-1 text-3xl font-semibold leading-tight tracking-tight text-emerald-900 tabular-nums sm:text-4xl">
                <CountUp value={returns.totals.itcClaimed} format={inrCompact} />
              </p>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-emerald-800/90">
                You&apos;ve claimed all of your available input credit — every rupee accounted for.
              </p>
            </GradientPanel>
          )}
        </div>
      </Reveal>

      {/* Only surface a banner when something's actually wrong — a GSTR-1 vs 3B
          sales mismatch is a real notice risk. The "all good" case is just a chip. */}
      {!allGood && (
        <Reveal delay={120}>
          <div
            className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-100 bg-gradient-to-br from-amber-50 via-amber-50/40 to-white px-4 py-4 sm:gap-4 sm:px-6 sm:py-5"
            style={{ boxShadow: KIT_CARD_SHADOW }}
          >
            <span className="mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-amber-100 ring-1 ring-amber-200/60">
              <AlertTriangle className="h-6 w-6 text-amber-600" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-amber-900">
                {mismatches.length} month{mismatches.length > 1 ? "s" : ""} need a closer look
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-amber-800/90">
                In {mismatches.map((m) => m.label).join(", ")}, the sales you reported in GSTR-1 don&apos;t match GSTR-3B.
                A gap here is a common reason GST notices get sent — worth checking with your accountant.
              </p>
            </div>
          </div>
        </Reveal>
      )}

      {/* The four numbers that matter — across the windowed months we have data for */}
      <Reveal delay={180}>
        <SectionHead
          title="At a glance"
          subtitle={`The last ${months.length} months across your filings`}
        />
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PILLARS.map((p, i) => {
            const pop = !!p.credit && showGap
            return (
              <Reveal key={p.key} delay={Math.min(i * 60, 240)}>
                <div className={pop ? "rounded-2xl ring-2 ring-amber-200" : ""}>
                  <StatTile
                    label={p.ret}
                    icon={p.Icon}
                    tone={p.tone}
                    value={p.key === "itcAvail" ? inr(p.total(returns)) : inrCompact(p.total(returns))}
                    sub={
                      <span className="block">
                        <span className="block font-medium text-gray-700">{p.title}</span>
                        <span className="mt-0.5 block leading-snug">{p.plain}</span>
                      </span>
                    }
                  />
                </div>
              </Reveal>
            )
          })}
        </div>
      </Reveal>

      {/* Latest month spotlight */}
      {latest && (
        <Reveal delay={240}>
          <LatestMonth m={latest} onOpenInvoices={setInvoicesPeriod} />
        </Reveal>
      )}

      {/* Trend */}
      {chart.length > 1 && (
        <Reveal delay={300}>
          <Card className="mb-8 p-4 sm:p-5">
            <SectionHead
              title="Sales vs. credit"
              subtitle="Green is what you sold; amber is the tax credit waiting for you on your purchases."
            />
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
          </Card>
        </Reveal>
      )}

      {/* Month-by-month filings */}
      <Reveal delay={360}>
        <SectionHead
          title="Your returns, month by month"
          action={<span className="text-xs text-gray-400">{filingsComplete} of {filingsTracked} months fully filed</span>}
        />
        <Card className="overflow-hidden">
          {months.map((m, i) => (
            <MonthRow key={m.period} m={m} last={i === months.length - 1} onOpenInvoices={setInvoicesPeriod} />
          ))}
        </Card>

        <p className="mt-4 flex items-center gap-1.5 text-xs text-gray-400">
          <Info className="h-3.5 w-3.5" />
          Read straight from the government GST portal. Reakon never files or changes anything without you.
        </p>
      </Reveal>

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
    <Card className="mb-8 bg-gradient-to-br from-gray-50 to-white p-4 sm:p-5">
      <SectionHead
        title={`Latest month — ${m.label}`}
        action={<FiledChips m={m} />}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Sales reported" value={m.sales ? inr(m.sales.taxable) : "—"} sub="GSTR-1" />
        <Stat label="Tax collected" value={m.sales ? inr(m.sales.tax) : "—"} sub="on your sales" />
        <Stat label="Credit available" value={m.purchases ? inr(m.purchases.itcAvailable) : "—"} sub={m.purchases ? `${m.purchases.docs} bills · ${m.purchases.suppliers} suppliers` : "GSTR-2B"} />
        <Stat label="Credit claimed" value={m.return3b ? inr(m.return3b.claimedItc) : "—"} sub="GSTR-3B" />
      </div>
      {recon?.comparable && (
        <div className={`mt-3 flex items-center gap-2 text-xs font-medium ${recon.match ? "text-emerald-700" : "text-amber-700"}`}>
          {recon.match
            ? <><CheckCircle2 className="h-3.5 w-3.5" /> GSTR-1 and GSTR-3B sales agree.</>
            : <><AlertTriangle className="h-3.5 w-3.5" /> GSTR-1 and GSTR-3B sales differ by {inr(Math.abs(recon.taxableDiff))} — worth a check.</>}
        </div>
      )}
      <button
        onClick={() => onOpenInvoices(m.period)}
        className="group mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm font-medium text-gray-700 transition-all duration-200 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900"
      >
        <ListChecks className="h-4 w-4" /> View every invoice for {m.label}
        <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
      </button>
    </Card>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white px-4 py-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-gray-900">{value}</p>
      <p className="mt-0.5 text-[11px] text-gray-400">{sub}</p>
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
  const aiRef = `${m.label} (FY ${m.fy}) — Sales ${m.sales ? inr(m.sales.taxable) : "not filed"}, Credit available ${m.purchases ? inr(m.purchases.itcAvailable) : "not generated"}, GSTR-1 ${m.sales?.filed ? "filed" : "pending"}, GSTR-3B ${m.return3b?.filed ? "filed" : "pending"}${mismatch ? ", GSTR-1/3B sales mismatch" : ""}`
  return (
    <div className={last ? "" : "border-b border-gray-100"}>
      <button onClick={() => setOpen((v) => !v)}
        data-ai-ref={aiRef}
        title="Click to reference in Reakon AI"
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-left transition-colors hover:bg-gray-50/60 sm:flex-nowrap sm:gap-4">
        <ChevronDown className={`h-4 w-4 flex-shrink-0 text-gray-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        <div className="w-20 flex-shrink-0 sm:w-24">
          <p className="text-sm font-medium text-gray-900">{m.label}</p>
          <p className="text-[11px] text-gray-400">FY {m.fy}</p>
        </div>
        <div className="hidden min-w-0 flex-1 sm:block">
          <p className="text-xs text-gray-400">Sales</p>
          <p className="text-sm tabular-nums text-gray-700">{m.sales ? inrCompact(m.sales.taxable) : "—"}</p>
        </div>
        <div className="hidden min-w-0 flex-1 md:block">
          <p className="text-xs text-gray-400">Credit available</p>
          <p className="text-sm tabular-nums text-gray-700">{m.purchases ? inrCompact(m.purchases.itcAvailable) : "—"}</p>
        </div>
        <div className="ml-auto flex flex-shrink-0 flex-wrap items-center justify-end gap-1.5">
          {mismatch && <AlertTriangle className="h-4 w-4 text-amber-500" />}
          <FiledChips m={m} />
        </div>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-1 bg-gray-50/40">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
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
            className="group mt-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 transition-all duration-200 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900"
          >
            <ListChecks className="h-3.5 w-3.5" /> View every invoice for {m.label}
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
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
      className={`fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm transition-opacity duration-200 ${shown ? "opacity-100" : "opacity-0"}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: "0 1px 3px rgba(16,24,40,0.05), 0 24px 60px -16px rgba(16,24,40,0.30)" }}
        className={`bg-white rounded-none sm:rounded-3xl w-full h-full sm:h-auto max-w-4xl max-h-screen sm:max-h-[88vh] overflow-hidden flex flex-col border border-gray-100 transition-all duration-200 ease-out ${shown ? "opacity-100 scale-100 translate-y-0" : "opacity-0 scale-95 translate-y-3"}`}
      >
        {/* header with tab-tinted gradient */}
        <div className={`relative px-4 pt-5 pb-4 sm:px-6 bg-gradient-to-br ${meta.grad} to-transparent`}>
          <button onClick={close} className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center text-gray-400 hover:text-gray-900 rounded-lg hover:bg-white/70 transition-colors"><X className="w-5 h-5" /></button>
          <div className="flex items-center gap-2 text-[11px] font-medium text-gray-500 mb-1 pr-10">
            <span className="inline-flex items-center gap-1.5"><span className="relative flex h-2 w-2" aria-hidden="true"><span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>Live from the GST portal</span>
          </div>
          <h2 className="text-xl font-semibold text-gray-900 pr-10">Invoices · {label}</h2>
          <p className="text-sm text-gray-500 mt-0.5">Every sale, purchase and uploaded bill for this month — in one place.</p>
        </div>

        {/* tabs */}
        <div className="flex gap-1.5 px-4 border-b border-gray-100 overflow-x-auto">
          {(Object.keys(TAB_META) as TabKey[]).map((k) => {
            const m = TAB_META[k]; const active = tab === k; const n = data?.counts[k] ?? 0
            return (
              <button key={k} onClick={() => setTab(k)}
                className={`group inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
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
    <div className="overflow-hidden rounded-2xl border border-gray-100" style={{ boxShadow: KIT_CARD_SHADOW }}>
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
        <tr
          key={r.id}
          className="hover:bg-emerald-50/40 transition-colors"
          data-ai-ref={`Sales invoice ${r.invoiceNo || "—"} to ${r.buyerGstin || "unknown buyer"} dated ${r.invoiceDate || "—"}, taxable ${inr(r.taxable)}, tax ${inr(r.totalTax)}, value ${inr(r.invoiceValue)}`}
          title="Click to reference in Reakon AI"
        >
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
        <tr
          key={r.id}
          className="hover:bg-amber-50/40 transition-colors"
          data-ai-ref={`Purchase invoice ${r.invoiceNo || "—"} from ${r.supplierName ?? "unknown supplier"}${r.supplierGstin ? ` (${r.supplierGstin})` : ""} dated ${r.invoiceDate || "—"}, taxable ${inr(r.taxable)}, tax ${inr(r.totalTax)}, credit ${r.itcAvailable ? "available" : "blocked"}`}
          title="Click to reference in Reakon AI"
        >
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
              r.itcAvailable ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-red-50 text-red-700 border-red-200"}`}>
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
  claimable_pending_connector: { label: "Claimable", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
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
          <tr
            key={r.id}
            className="hover:bg-sky-50/40 transition-colors"
            data-ai-ref={`Uploaded bill ${r.invoiceNo ?? "—"} from ${r.vendorName ?? "unknown vendor"} dated ${r.invoiceDate ?? "—"}, total ${r.total == null ? "—" : inr(r.total)}${itc ? `, ${itc.label}` : ", pending"}`}
            title="Click to reference in Reakon AI"
          >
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
