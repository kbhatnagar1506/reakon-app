"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import {
  RefreshCw, Loader2, CheckCircle2, AlertTriangle, HelpCircle, FileWarning, ChevronDown, Sparkles, CopyCheck, Clock,
} from "lucide-react"
import type { ReconView, ReconFinding, ReconSide } from "@/lib/gst/reconcile"

const CARD_SHADOW = "0 1px 3px rgba(0,0,0,0.06), 0 4px 16px -4px rgba(0,0,0,0.10)"
function money(n: number | null): string {
  if (n === null) return "—"
  return "₹" + Math.round(n).toLocaleString("en-IN")
}

/** Compact "how long ago" for the last reconcile run — purely presentational. */
function relativeTime(iso: string): string | null {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return null
  const mins = Math.round((Date.now() - then) / 60000)
  if (mins < 1) return "just now"
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? "" : "s"} ago`
  const days = Math.round(hrs / 24)
  return `${days} day${days === 1 ? "" : "s"} ago`
}

export default function ReconcileView({ view, demo = false }: { view: ReconView; demo?: boolean }) {
  const router = useRouter()
  const [running, setRunning] = useState(false)
  const [err, setErr] = useState("")

  async function rerun() {
    if (demo) return
    setRunning(true); setErr("")
    try {
      const res = await fetch("/api/gst/reconcile", { method: "POST" })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || "Reconcile failed.")
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Reconcile failed.")
    } finally { setRunning(false) }
  }

  const s = view.summary
  const allClear = s.atRisk === 0 && s.review === 0 && s.needsAttention === 0
  const lastRun = view.lastRun
    ? new Date(view.lastRun).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : null
  const lastRunAgo = view.lastRun ? relativeTime(view.lastRun) : null

  return (
    <div>
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Reconciliation</h1>
          <p className="text-sm text-gray-500 mt-1">
            Your forwarded bills, matched against what your vendors actually filed — every rupee accounted for.
          </p>
        </div>
        <button
          onClick={rerun}
          disabled={running || demo}
          className="flex-shrink-0 inline-flex items-center gap-2 text-sm font-medium px-4 h-10 rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
          style={{ boxShadow: CARD_SHADOW }}
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          {running ? "Reconciling…" : "Re-run"}
        </button>
      </div>

      {err && <p className="mb-4 text-sm text-red-600">{err}</p>}

      {/* HERO — correctness felt at a glance */}
      {allClear ? (
        <div className="mb-6 rounded-2xl px-6 py-7 flex items-center gap-5 bg-gradient-to-br from-emerald-50 to-white border border-emerald-100" style={{ boxShadow: CARD_SHADOW }}>
          <div className="w-14 h-14 rounded-2xl bg-emerald-500 flex items-center justify-center flex-shrink-0">
            <CheckCircle2 className="w-8 h-8 text-white" />
          </div>
          <div>
            <p className="text-lg font-bold text-gray-900">
              {s.totalBills > 0 ? `All ${s.totalBills} bill${s.totalBills === 1 ? "" : "s"} reconciled` : "Nothing to reconcile yet"}
            </p>
            <p className="text-sm text-gray-500 mt-0.5">
              {s.totalBills > 0
                ? "Every bill you forwarded matches what your vendor filed. Your input credit is fully accounted for."
                : "Forward your purchase bills on WhatsApp and we'll match each one against your 2B/2A automatically."}
              {lastRun ? <span className="text-gray-400"> · checked {lastRun}</span> : null}
            </p>
            {lastRun ? <StalenessHint ago={lastRunAgo} /> : null}
          </div>
        </div>
      ) : (
        <div className="mb-6 rounded-2xl px-6 py-5 bg-white border border-gray-100" style={{ boxShadow: CARD_SHADOW }}>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center flex-shrink-0">
              <CheckCircle2 className="w-7 h-7 text-emerald-500" />
            </div>
            <div className="flex-1">
              <p className="text-base font-bold text-gray-900">
                <span className="tabular-nums">{s.matched}</span> of <span className="tabular-nums">{s.totalBills}</span> bills matched what your vendors filed
              </p>
              <p className="text-sm text-gray-500 mt-0.5">
                The rest are pulled out below — your eye should go straight to them.
                {lastRun ? <span className="text-gray-400"> · checked {lastRun}</span> : null}
              </p>
              {lastRun ? <StalenessHint ago={lastRunAgo} /> : null}
            </div>
          </div>
          {/* exception tally — visibility, not scores */}
          <div className="flex flex-wrap gap-2 mt-4">
            {s.atRisk > 0 && <Tally tone="red" n={s.atRisk} label={`at risk · ${money(s.atRiskTax)}`} />}
            {s.review > 0 && <Tally tone="amber" n={s.review} label="need your eyes" />}
            {s.needsAttention > 0 && <Tally tone="amber" n={s.needsAttention} label="to check" />}
            {s.duplicates > 0 && <Tally tone="gray" n={s.duplicates} label="sent twice" />}
            {s.unbooked > 0 && <Tally tone="gray" n={s.unbooked} label="bills not sent to us" />}
          </div>
        </div>
      )}

      {/* AT RISK — vendor hasn't filed (the money) */}
      {view.atRisk.length > 0 && (
        <Section
          icon={<AlertTriangle className="w-4 h-4 text-red-500" />}
          title="Vendors haven't filed these"
          subtitle={`${money(s.atRiskTax)} of input credit is at risk — chase the vendor or it won't reach your 2B.`}
        >
          {view.atRisk.map((f) => <ExceptionCard key={f.id} f={f} tone="red" rightEmpty="No matching invoice in your 2B/2A — this vendor hasn't filed it." />)}
        </Section>
      )}

      {/* NEEDS YOUR EYES — the only review path */}
      {view.review.length > 0 && (
        <Section
          icon={<HelpCircle className="w-4 h-4 text-amber-500" />}
          title="Need your eyes"
          subtitle="We couldn't match these with confidence. A quick look settles it."
        >
          {view.review.map((f) => <ExceptionCard key={f.id} f={f} tone="amber" rightEmpty="No confident match — is this invoice filed under a different number?" showReasoning />)}
        </Section>
      )}

      {/* TO CHECK — matched but something's off */}
      {view.attention.length > 0 && (
        <Section
          icon={<FileWarning className="w-4 h-4 text-amber-500" />}
          title="Matched — but check these"
          subtitle="We found the invoice, but a detail doesn't line up."
        >
          {view.attention.map((f) => <ExceptionCard key={f.id} f={f} tone="amber" highlightDiff />)}
        </Section>
      )}

      {/* SENT TWICE — same bill forwarded twice; we counted it once. Reassuring, not an alarm. */}
      {view.duplicates.length > 0 && <Duplicates items={view.duplicates} />}

      {/* UNBOOKED — 2B has it, we don't have the bill */}
      {view.unbooked.length > 0 && <Unbooked items={view.unbooked} />}
    </div>
  )
}

/** Subtle reassurance that findings auto-refresh on the daily run — and how to refresh now. */
function StalenessHint({ ago }: { ago: string | null }) {
  return (
    <p className="flex items-center gap-1.5 mt-2 text-[11px] text-gray-400">
      <Clock className="w-3 h-3 flex-shrink-0" />
      <span>
        {ago ? <>Last checked {ago}. </> : null}
        Findings refresh automatically every day — or hit <span className="font-medium text-gray-500">Re-run</span> to check now.
      </span>
    </p>
  )
}

function Tally({ tone, n, label }: { tone: "red" | "amber" | "gray"; n: number; label: string }) {
  const cls = tone === "red" ? "bg-red-50 text-red-700 border-red-200"
    : tone === "amber" ? "bg-amber-50 text-amber-700 border-amber-200"
    : "bg-gray-50 text-gray-600 border-gray-200"
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border ${cls}`}>
      <span className="tabular-nums font-bold">{n}</span> {label}
    </span>
  )
}

function Section({ icon, title, subtitle, children }: { icon: React.ReactNode; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <h2 className="text-sm font-bold text-gray-900">{title}</h2>
      </div>
      <p className="text-xs text-gray-500 mb-3">{subtitle}</p>
      <div className="space-y-2.5">{children}</div>
    </div>
  )
}

/** One exception, shown as bill ↔ portal side-by-side so the match (or gap) is self-evident. */
function ExceptionCard({ f, tone, rightEmpty, highlightDiff, showReasoning }: {
  f: ReconFinding; tone: "red" | "amber"; rightEmpty?: string; highlightDiff?: boolean; showReasoning?: boolean
}) {
  const ring = tone === "red" ? "border-red-100" : "border-amber-100"
  const diffs = highlightDiff && f.bill && f.matched ? fieldDiffs(f.bill, f.matched) : new Set<string>()
  return (
    <div className={`rounded-2xl bg-white border ${ring} overflow-hidden`} style={{ boxShadow: CARD_SHADOW }}>
      <div className="flex items-center justify-between px-5 py-2.5 border-b border-gray-50">
        <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
          {f.bill?.name ?? f.matched?.name ?? f.bill?.gstin ?? "—"}
        </span>
        <span className={`text-sm font-bold tabular-nums ${tone === "red" ? "text-red-600" : "text-gray-900"}`}>{money(f.taxAmount)}</span>
      </div>
      <div className="grid grid-cols-2 divide-x divide-gray-50">
        {f.bill
          ? <Column label="Your bill" side={f.bill} diffs={diffs} />
          : <EmptyColumn label="Your bill" message="No bill on file." />}
        {f.matched
          ? <Column label={f.matchSource === "2a" ? "GST portal · 2A" : "GST portal · 2B"} side={f.matched} diffs={diffs} matchedSide />
          : <EmptyColumn label="GST portal" message={rightEmpty ?? "No match found."} />}
      </div>
      {showReasoning && f.aiReasoning && (
        <div className="px-5 py-2.5 bg-amber-50/40 border-t border-amber-100 flex items-start gap-2">
          <Sparkles className="w-3.5 h-3.5 text-amber-500 mt-0.5 flex-shrink-0" />
          <p className="text-xs text-amber-800/90 leading-relaxed">{f.aiReasoning}</p>
        </div>
      )}
    </div>
  )
}

const FIELD_ROWS: { key: keyof ReconSide; label: string; money?: boolean }[] = [
  { key: "invoiceNo", label: "Invoice #" },
  { key: "date", label: "Date" },
  { key: "taxable", label: "Taxable", money: true },
  { key: "tax", label: "Tax", money: true },
  { key: "gstin", label: "GSTIN" },
]

function Column({ label, side, diffs, matchedSide }: { label: string; side: ReconSide; diffs: Set<string>; matchedSide?: boolean }) {
  return (
    <div className={`px-5 py-3 ${matchedSide ? "bg-gray-50/40" : ""}`}>
      <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-2">{label}</p>
      <dl className="space-y-1.5">
        {FIELD_ROWS.map(({ key, label, money: isMoney }) => {
          const v = side[key]
          const diff = diffs.has(key)
          return (
            <div key={key} className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] text-gray-400">{label}</dt>
              <dd className={`text-xs tabular-nums truncate ${diff ? "text-amber-700 font-semibold" : "text-gray-700"} ${key === "gstin" || key === "invoiceNo" ? "font-mono" : ""}`}>
                {isMoney ? money(v as number | null) : (v ?? "—")}
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

function EmptyColumn({ label, message }: { label: string; message: string }) {
  return (
    <div className="px-5 py-3 bg-red-50/30 flex flex-col justify-center">
      <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">{label}</p>
      <p className="text-xs text-red-700/80 leading-relaxed">{message}</p>
    </div>
  )
}

function fieldDiffs(bill: ReconSide, matched: ReconSide): Set<string> {
  const d = new Set<string>()
  const close = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) <= Math.max(1, 0.01 * Math.max(Math.abs(a), Math.abs(b)))
  if (!close(bill.taxable, matched.taxable)) d.add("taxable")
  if (!close(bill.tax, matched.tax)) d.add("tax")
  return d
}

/** Same bill forwarded twice. No portal side — it's bill-vs-bill. Calm + reassuring: we de-duped it. */
function Duplicates({ items }: { items: ReconFinding[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mb-6 rounded-2xl bg-white border border-gray-100 overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-gray-50/60 transition-colors">
        <CopyCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
        <div className="flex-1 text-left">
          <p className="text-sm font-semibold text-gray-900">{items.length} bill{items.length === 1 ? "" : "s"} you forwarded twice — counted once</p>
          <p className="text-xs text-gray-500 mt-0.5">We kept one copy and ignored the duplicate, so your credit isn&apos;t double-counted. Nothing to do.</p>
        </div>
        <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="divide-y divide-gray-50 border-t border-gray-50">
          {items.map((f) => (
            <div key={f.id} className="flex items-center gap-3 px-5 py-2.5">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-700 truncate">{f.bill?.name ?? f.bill?.gstin ?? "—"}</p>
                <p className="text-xs text-gray-400 font-mono truncate">{f.bill?.invoiceNo}{f.bill?.date ? ` · ${f.bill.date}` : ""}{f.bill?.gstin ? ` · ${f.bill.gstin}` : ""}</p>
              </div>
              <span className="text-xs text-gray-400 mr-1">duplicate</span>
              <span className="text-sm font-medium text-gray-400 tabular-nums line-through">{money(f.taxAmount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Unbooked({ items }: { items: ReconFinding[] }) {
  const [open, setOpen] = useState(false)
  const total = items.reduce((s, f) => s + f.taxAmount, 0)
  return (
    <div className="mb-6 rounded-2xl bg-white border border-gray-100 overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-gray-50/60 transition-colors">
        <FileWarning className="w-4 h-4 text-gray-400 flex-shrink-0" />
        <div className="flex-1 text-left">
          <p className="text-sm font-semibold text-gray-900">{items.length} invoice{items.length === 1 ? "" : "s"} your vendors filed — but you haven&apos;t sent us the bill</p>
          <p className="text-xs text-gray-500 mt-0.5">Forward them on WhatsApp so your register is complete. <span className="tabular-nums">{money(total)}</span> of credit.</p>
        </div>
        <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="divide-y divide-gray-50 border-t border-gray-50">
          {items.slice(0, 100).map((f) => (
            <div key={f.id} className="flex items-center gap-3 px-5 py-2.5">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-700 truncate">{f.matched?.name ?? f.matched?.gstin ?? "—"}</p>
                <p className="text-xs text-gray-400 font-mono truncate">{f.matched?.invoiceNo}{f.matched?.date ? ` · ${f.matched.date}` : ""}{f.matched?.gstin ? ` · ${f.matched.gstin}` : ""}</p>
              </div>
              <span className="text-sm font-semibold text-gray-700 tabular-nums">{money(f.taxAmount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
