"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import {
  RefreshCw, Loader2, ShieldCheck, AlertTriangle, HelpCircle, FileWarning, ChevronDown, CopyCheck, Clock, Check, X, Info, History,
} from "lucide-react"
import type { ReconView, ReconFinding, ReconSide, MatchSignals, ReconRunSummary } from "@/lib/gst/reconcile"
import { CARD_SHADOW, CountUp, SectionHead, StatTile } from "@/app/dashboard/_components/ui"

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

export default function ReconcileView({ view, demo = false, history = [], changedBillIds = [] }: {
  view: ReconView; demo?: boolean; history?: ReconRunSummary[]; changedBillIds?: string[]
}) {
  const router = useRouter()
  const [running, setRunning] = useState(false)
  const [err, setErr] = useState("")
  const changed = new Set(changedBillIds)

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
    ? new Date(view.lastRun).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : null
  const lastRunAgo = view.lastRun ? relativeTime(view.lastRun) : null

  // Re-run control — same logic/handlers, restyled to the system's pill affordance.
  const RerunButton = (
    <button
      onClick={rerun}
      disabled={running || demo}
      className="inline-flex w-full flex-shrink-0 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 h-10 text-sm font-medium text-gray-700 transition-all duration-200 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-50 sm:w-auto sm:justify-start"
      style={{ boxShadow: CARD_SHADOW }}
    >
      {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
      {running ? "Reconciling…" : "Re-run"}
    </button>
  )

  return (
    <div>
      {/* Page header */}
      <div className="reveal mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-gray-900">Reconciliation</h1>
          <p className="mt-1 text-sm text-gray-500">
            Your forwarded bills, matched against what your vendors actually filed — every rupee accounted for.
          </p>
        </div>
        {RerunButton}
      </div>

      {err && <p className="reveal mb-4 text-sm text-red-700">{err}</p>}

      {/* HERO — correctness felt at a glance */}
      {allClear ? (
        <section
          className="reveal relative mb-6 overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-white px-5 py-6 sm:px-7 sm:py-7"
          style={{ boxShadow: CARD_SHADOW, animationDelay: "90ms" }}
        >
          <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" aria-hidden="true" />
          <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
          <div className="relative flex items-start gap-4">
            <span className="relative mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-100 ring-1 ring-emerald-200/60">
              <span className="pulse-ring absolute inset-0 rounded-2xl bg-emerald-400/30" aria-hidden="true" />
              <ShieldCheck className="relative h-6 w-6 text-emerald-600" />
            </span>
            <div className="min-w-0 flex-1">
              {s.totalBills > 0 ? (
                <>
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-emerald-700">All accounted for</h2>
                  <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 tabular-nums">
                    <CountUp value={s.totalBills} format={(n) => String(Math.round(n))} />
                    <span className="ml-1.5 text-base font-normal text-gray-500">
                      bill{s.totalBills === 1 ? "" : "s"} reconciled
                    </span>
                  </p>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                    Every bill you forwarded matches what your vendor filed. Your input credit is fully accounted for.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-gray-900">Nothing to reconcile yet</h2>
                  <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-600">
                    Forward your purchase bills on WhatsApp and we&apos;ll match each one against your 2B/2A automatically.
                  </p>
                </>
              )}
              {lastRun ? <StalenessHint ago={lastRunAgo} /> : null}
            </div>
          </div>
        </section>
      ) : (
        <section
          className="reveal relative mb-6 overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-white px-5 py-6 sm:px-7"
          style={{ boxShadow: CARD_SHADOW, animationDelay: "90ms" }}
        >
          <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" aria-hidden="true" />
          <div className="relative flex items-start gap-4">
            <span className="mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-100 ring-1 ring-emerald-200/60">
              <ShieldCheck className="h-6 w-6 text-emerald-600" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Matched against your portal</h2>
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
              </div>
              <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 tabular-nums">
                {s.matched}
                <span className="text-base font-normal text-gray-500"> of {s.totalBills} bills matched</span>
              </p>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                The rest are pulled out below — your eye should go straight to them.
              </p>
              {lastRun ? <StalenessHint ago={lastRunAgo} /> : null}
            </div>
          </div>
        </section>
      )}

      {/* Exception tally — stat tiles for visibility, not scores. Rationed color. */}
      {!allClear && (
        <div className="reveal mb-7 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" style={{ animationDelay: "150ms" }}>
          {s.atRisk > 0 && (
            <StatTile label="At risk" value={s.atRisk} tone="red" icon={AlertTriangle} sub={`${money(s.atRiskTax)} of credit`} />
          )}
          {s.review > 0 && (
            <StatTile label="Need your eyes" value={s.review} tone="amber" icon={HelpCircle} sub="couldn't match" />
          )}
          {s.needsAttention > 0 && (
            <StatTile label="To check" value={s.needsAttention} tone="amber" icon={FileWarning} sub="detail off" />
          )}
          {s.notClaimable > 0 && (
            <StatTile label="Not claimable" value={s.notClaimable} tone="gray" icon={FileWarning} sub="nothing to chase" />
          )}
          {s.duplicates > 0 && (
            <StatTile label="Sent twice" value={s.duplicates} tone="gray" icon={CopyCheck} sub="counted once" />
          )}
          {s.unbooked > 0 && (
            <StatTile label="Not sent to us" value={s.unbooked} tone="gray" icon={FileWarning} sub="filed by vendor" />
          )}
        </div>
      )}

      {/* AT RISK — vendor hasn't filed (the money) */}
      {view.atRisk.length > 0 && (
        <Section
          delay={210}
          icon={<AlertTriangle className="h-4 w-4 text-red-500" />}
          count={view.atRisk.length}
          title="Vendors haven't filed these"
          subtitle={`${money(s.atRiskTax)} of input credit is at risk — chase the vendor or it won't reach your 2B.`}
        >
          {view.atRisk.map((f, i) => <ExceptionCard key={f.id} f={f} tone="red" i={i} rightEmpty="No matching invoice in your 2B/2A — this vendor hasn't filed it." changed={!!f.billId && changed.has(f.billId)} />)}
        </Section>
      )}

      {/* NEEDS YOUR EYES — the only review path */}
      {view.review.length > 0 && (
        <Section
          delay={270}
          icon={<HelpCircle className="h-4 w-4 text-amber-500" />}
          count={view.review.length}
          title="Need your eyes"
          subtitle="We couldn't match these with confidence. A quick look settles it."
        >
          {view.review.map((f, i) => <ExceptionCard key={f.id} f={f} tone="amber" i={i} rightEmpty="No confident match — is this invoice filed under a different number?" showReasoning changed={!!f.billId && changed.has(f.billId)} />)}
        </Section>
      )}

      {/* TO CHECK — matched but something's off */}
      {view.attention.length > 0 && (
        <Section
          delay={330}
          icon={<FileWarning className="h-4 w-4 text-amber-500" />}
          count={view.attention.length}
          title="Matched — but check these"
          subtitle="We found the invoice, but a detail doesn't line up."
        >
          {view.attention.map((f, i) => <ExceptionCard key={f.id} f={f} tone="amber" i={i} highlightDiff changed={!!f.billId && changed.has(f.billId)} />)}
        </Section>
      )}

      {/* NOT CLAIMABLE — missing-in-2B bills that are 17(5)-blocked / 16(4)-expired /
          reverse-charge. They're real bills but the credit can't be claimed even if
          the vendor files, so there's nothing to chase — and they have NO portal
          match, so they must NOT sit under "Matched — but check these". */}
      {view.notClaimable.length > 0 && (
        <Section
          delay={360}
          icon={<FileWarning className="h-4 w-4 text-gray-400" />}
          count={view.notClaimable.length}
          title="Not claimable — nothing to chase"
          subtitle="Real bills, but the credit is blocked (§17(5)), past its 16(4) deadline, or reverse-charge — it won't reach your 2B even if the vendor files."
        >
          {view.notClaimable.map((f, i) => <ExceptionCard key={f.id} f={f} tone="amber" i={i} rightEmpty="Not claimable — blocked, expired or reverse-charge." changed={!!f.billId && changed.has(f.billId)} />)}
        </Section>
      )}

      {/* MATCHED — the auto-reconciled bills. Same open detail-card treatment as the
          exception sections above (bill↔portal columns + why-it-matched reasoning),
          not a flat collapsed accordion — this IS the "your credit, confirmed" evidence. */}
      {view.matched.length > 0 && (
        <Section
          delay={390}
          icon={<ShieldCheck className="h-4 w-4 text-emerald-500" />}
          count={view.matched.length}
          title="Matched against your 2B/2A"
          subtitle={`${money(view.matched.reduce((s, f) => s + f.taxAmount, 0))} of credit confirmed — invoice, date and value all line up.`}
        >
          {view.matched.map((f, i) => <ExceptionCard key={f.id} f={f} tone="emerald" i={i} rightEmpty="No portal match on file." showReasoning changed={!!f.billId && changed.has(f.billId)} />)}
        </Section>
      )}

      {/* SENT TWICE — same bill forwarded twice; we counted it once. Reassuring, not an alarm. */}
      {view.duplicates.length > 0 && <Duplicates items={view.duplicates} delay={420} />}

      {/* UNBOOKED — 2B has it, we don't have the bill */}
      {view.unbooked.length > 0 && <Unbooked items={view.unbooked} delay={480} />}

      {/* PREVIOUS RUNS — the reconciliation ledger: when, why, and what moved. */}
      {history.length > 0 && <RunHistory runs={history} delay={510} />}
    </div>
  )
}

/** Human labels for run-count deltas — only states worth narrating. */
const DELTA_LABEL: Record<string, string> = {
  matched_exact: "matched", matched_fuzzy: "matched", matched_ai: "matched",
  missing_in_2b: "at-risk", needs_review: "review", unbooked: "unbooked",
  value_mismatch: "check", ims_rejected: "check", duplicate: "duplicate",
}
function deltaLine(deltas: Record<string, number> | null): string {
  if (!deltas) return "first recorded run"
  const agg = new Map<string, number>()
  for (const [state, d] of Object.entries(deltas)) {
    const label = DELTA_LABEL[state] ?? state
    agg.set(label, (agg.get(label) ?? 0) + d)
  }
  const parts = [...agg.entries()].filter(([, d]) => d !== 0)
    .map(([label, d]) => `${d > 0 ? "+" : "−"}${Math.abs(d)} ${label}`)
  return parts.length ? parts.join(" · ") : "no changes"
}

const TRIGGER_LABEL: Record<string, string> = {
  "new bill": "new bill", "2B update": "2B sync", "2A update": "2A sync",
  manual: "re-run", agent: "WhatsApp", cron: "daily check", upload: "upload", backfill: "history start",
}

function RunHistory({ runs, delay }: { runs: ReconRunSummary[]; delay?: number }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className="reveal mb-7 overflow-hidden rounded-2xl bg-white border border-gray-100"
      style={{ boxShadow: CARD_SHADOW, animationDelay: `${delay ?? 0}ms` }}
    >
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-5 py-4 transition-colors hover:bg-gray-50/60">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-gray-50 ring-1 ring-gray-100">
          <History className="h-4 w-4 text-gray-400" />
        </span>
        <div className="flex-1 text-left">
          <p className="text-sm font-semibold text-gray-900">Previous runs</p>
          <p className="mt-0.5 text-xs text-gray-500">
            Every reconcile we&apos;ve run — what triggered it and what moved. Last {runs.length} kept.
          </p>
        </div>
        <ChevronDown className={`h-4 w-4 flex-shrink-0 text-gray-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="divide-y divide-gray-50 border-t border-gray-50">
          {runs.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-gray-700">
                  {new Date(r.startedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                </p>
                <p className="mt-0.5 truncate text-xs text-gray-400">{deltaLine(r.deltas)}</p>
              </div>
              <span className="flex-shrink-0 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-500">
                {TRIGGER_LABEL[r.trigger] ?? r.trigger}
              </span>
            </div>
          ))}
        </div>
      )}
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

function Section({ icon, title, subtitle, count, delay, children }: {
  icon: React.ReactNode; title: string; subtitle: string; count?: number; delay?: number; children: React.ReactNode
}) {
  return (
    <section className="reveal mb-7" style={{ animationDelay: `${delay ?? 0}ms` }}>
      <SectionHead
        title={title}
        count={count}
        subtitle={subtitle}
        action={<span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gray-50 ring-1 ring-gray-100">{icon}</span>}
      />
      <div className="space-y-3">{children}</div>
    </section>
  )
}

/** One exception, shown as bill ↔ portal side-by-side so the match (or gap) is self-evident. */
function ExceptionCard({ f, tone, i, rightEmpty, highlightDiff, showReasoning, changed }: {
  f: ReconFinding; tone: "red" | "amber" | "emerald"; i: number; rightEmpty?: string; highlightDiff?: boolean; showReasoning?: boolean; changed?: boolean
}) {
  const ring = tone === "red" ? "border-red-100" : tone === "emerald" ? "border-emerald-100" : "border-amber-100"
  const diffs = highlightDiff && f.bill && f.matched ? fieldDiffs(f.bill, f.matched) : new Set<string>()
  // Show the reasoning footer only when it adds something the two columns don't:
  // signal chips to scan, or an AI/review read. A pure at-risk finding (no match,
  // no signals) is already fully explained by the red "hasn't filed it" column.
  // `showReasoning` forces it on for sections (Review, Matched) where the "why"
  // is the point even without a strong signal to point at.
  const hasSignal = f.signals.invoice != null || f.signals.dateDeltaDays != null || f.signals.valueMatch != null
  const showFooter = (f.reasoning || f.aiReasoning) && (hasSignal || f.tier === "ai" || showReasoning)
  const toneLabel = tone === "red" ? "at risk — vendor hasn't filed" : tone === "emerald" ? "matched against portal" : "needs review"
  const aiRef = `Recon: ${f.bill?.name ?? f.matched?.name ?? f.bill?.gstin ?? "unknown"} — ${toneLabel}, tax ${money(f.taxAmount)}${f.bill?.invoiceNo ? `, invoice ${f.bill.invoiceNo}` : ""}${(f.reasoning || f.aiReasoning) ? `. ${f.reasoning ?? f.aiReasoning}` : ""}`
  return (
    <div
      className={`reveal overflow-hidden rounded-2xl bg-white border ${ring} transition-all duration-200 hover:-translate-y-0.5 shadow-[0_1px_3px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.10)] hover:shadow-[0_4px_14px_rgba(16,24,40,0.07),0_20px_40px_-14px_rgba(16,24,40,0.18)]`}
      style={{ animationDelay: `${i * 60}ms` }}
      data-ai-ref={aiRef}
      title="Click to reference in Reakon AI"
    >
      <div className="flex items-center justify-between gap-3 border-b border-gray-50 px-5 py-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold uppercase tracking-wide text-gray-500">
            {f.bill?.name ?? f.matched?.name ?? f.bill?.gstin ?? "—"}
          </span>
          {changed && (
            <span className="flex-shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-600 ring-1 ring-blue-100" title="This finding changed in the latest reconcile run">
              changed
            </span>
          )}
        </span>
        <span className={`flex-shrink-0 text-sm font-semibold tabular-nums ${tone === "red" ? "text-red-700" : tone === "emerald" ? "text-emerald-700" : "text-gray-900"}`}>{money(f.taxAmount)}</span>
      </div>
      <div className="grid grid-cols-1 divide-y divide-gray-50 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        {f.bill
          ? <Column label="Your bill" side={f.bill} diffs={diffs} />
          : <EmptyColumn label="Your bill" message="No bill on file." />}
        {f.matched
          ? <Column label={f.matchSource === "2a" ? "GST portal · 2A" : "GST portal · 2B"} side={f.matched} diffs={diffs} matchedSide />
          : <EmptyColumn label="GST portal" message={rightEmpty ?? "No match found."} />}
      </div>
      {showFooter && (
        <div className="space-y-2 border-t border-gray-100 bg-gray-50/60 px-5 py-3">
          <SignalChips s={f.signals} />
          <div className="flex items-start gap-2">
            {f.tier === "ai"
              ? <img src="/reakon-ai-mark.png" alt="" className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 object-contain" />
              : <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-gray-400" />}
            <p className="text-xs leading-relaxed text-gray-600">{f.reasoning ?? f.aiReasoning}</p>
          </div>
        </div>
      )}
    </div>
  )
}

/** Compact "data points" chips — the concrete signals behind the reconcile verdict. */
function SignalChips({ s }: { s: MatchSignals }) {
  const chips: { label: string; ok: boolean | null }[] = []
  if (s.invoice != null) {
    chips.push({
      label: s.invoice === "exact" ? "Invoice # matches" : s.invoice === "none" ? "Invoice # differs" : `Invoice # ${s.invoice}`,
      ok: s.invoice === "exact" ? true : s.invoice === "none" ? false : null,
    })
  }
  if (s.dateDeltaDays != null) {
    chips.push({ label: s.dateDeltaDays === 0 ? "Same date" : `${s.dateDeltaDays}d apart`, ok: s.dateDeltaDays <= 5 ? true : null })
  }
  if (s.valueMatch != null) {
    chips.push({ label: s.valueMatch ? "Value matches" : "Value differs", ok: s.valueMatch })
  }
  if (!chips.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((c, i) => {
        const cls = c.ok === true ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : c.ok === false ? "border-red-200 bg-red-50 text-red-700"
          : "border-gray-200 bg-white text-gray-500"
        return (
          <span key={i} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`}>
            {c.ok === true ? <Check className="h-3 w-3" /> : c.ok === false ? <X className="h-3 w-3" /> : null}
            {c.label}
          </span>
        )
      })}
    </div>
  )
}

/** Normalise a date to DD-MM-YYYY (the GST/Indian convention) whether it arrives as
 *  ISO YYYY-MM-DD (bill side, from document_extractions) or already DD-MM-YYYY (portal
 *  side, from reconciliation_results) — the two sides of the card must not disagree. */
function fmtDate(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) return "—"
  const s = v.trim()
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : s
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
    <div className={`px-4 py-3 sm:px-5 ${matchedSide ? "bg-gray-50/40" : ""}`}>
      <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-2">{label}</p>
      <dl className="space-y-1.5">
        {FIELD_ROWS.map(({ key, label, money: isMoney }) => {
          const v = side[key]
          const diff = diffs.has(key)
          return (
            <div key={key} className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] text-gray-400">{label}</dt>
              <dd className={`text-xs tabular-nums truncate ${diff ? "text-amber-700 font-semibold" : "text-gray-700"} ${key === "gstin" || key === "invoiceNo" ? "font-mono" : ""}`}>
                {isMoney ? money(v as number | null) : key === "date" ? fmtDate(v) : (v ?? "—")}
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
    <div className="px-4 py-3 sm:px-5 bg-red-50/30 flex flex-col justify-center">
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
function Duplicates({ items, delay }: { items: ReconFinding[]; delay?: number }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className="reveal mb-7 overflow-hidden rounded-2xl bg-white border border-gray-100"
      style={{ boxShadow: CARD_SHADOW, animationDelay: `${delay ?? 0}ms` }}
    >
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-5 py-4 transition-colors hover:bg-gray-50/60">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-50 ring-1 ring-emerald-100">
          <CopyCheck className="h-4 w-4 text-emerald-500" />
        </span>
        <div className="flex-1 text-left">
          <p className="text-sm font-semibold text-gray-900">{items.length} bill{items.length === 1 ? "" : "s"} you forwarded twice — counted once</p>
          <p className="mt-0.5 text-xs text-gray-500">We kept one copy and ignored the duplicate, so your credit isn&apos;t double-counted. Nothing to do.</p>
        </div>
        <ChevronDown className={`h-4 w-4 flex-shrink-0 text-gray-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="divide-y divide-gray-50 border-t border-gray-50">
          {items.map((f) => (
            <div
              key={f.id}
              className="flex items-center gap-3 px-5 py-3"
              data-ai-ref={`Duplicate bill ${f.bill?.name ?? f.bill?.gstin ?? "unknown"} — invoice ${f.bill?.invoiceNo ?? "—"}${f.bill?.date ? ` dated ${f.bill.date}` : ""}, ${money(f.taxAmount)} counted once, not double-counted`}
              title="Click to reference in Reakon AI"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-gray-700">{f.bill?.name ?? f.bill?.gstin ?? "—"}</p>
                <p className="truncate font-mono text-xs text-gray-400">{f.bill?.invoiceNo}{f.bill?.date ? ` · ${f.bill.date}` : ""}{f.bill?.gstin ? ` · ${f.bill.gstin}` : ""}</p>
              </div>
              <span className="mr-1 text-xs text-gray-400">duplicate</span>
              <span className="text-sm font-medium tabular-nums text-gray-400 line-through">{money(f.taxAmount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Unbooked({ items, delay }: { items: ReconFinding[]; delay?: number }) {
  const [open, setOpen] = useState(false)
  const total = items.reduce((s, f) => s + f.taxAmount, 0)
  return (
    <div
      className="reveal mb-7 overflow-hidden rounded-2xl bg-white border border-gray-100"
      style={{ boxShadow: CARD_SHADOW, animationDelay: `${delay ?? 0}ms` }}
    >
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-5 py-4 transition-colors hover:bg-gray-50/60">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-gray-50 ring-1 ring-gray-100">
          <FileWarning className="h-4 w-4 text-gray-400" />
        </span>
        <div className="flex-1 text-left">
          <p className="text-sm font-semibold text-gray-900">{items.length} invoice{items.length === 1 ? "" : "s"} your vendors filed — but you haven&apos;t sent us the bill</p>
          <p className="mt-0.5 text-xs text-gray-500">Forward them on WhatsApp so your register is complete. <span className="tabular-nums">{money(total)}</span> of credit.</p>
        </div>
        <ChevronDown className={`h-4 w-4 flex-shrink-0 text-gray-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="divide-y divide-gray-50 border-t border-gray-50">
          {items.slice(0, 100).map((f) => (
            <div
              key={f.id}
              className="flex items-center gap-3 px-5 py-3"
              data-ai-ref={`Unbooked invoice from ${f.matched?.name ?? f.matched?.gstin ?? "unknown vendor"} — invoice ${f.matched?.invoiceNo ?? "—"}${f.matched?.date ? ` dated ${f.matched.date}` : ""}, ${money(f.taxAmount)} filed by vendor, no bill sent to us yet`}
              title="Click to reference in Reakon AI"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-gray-700">{f.matched?.name ?? f.matched?.gstin ?? "—"}</p>
                <p className="truncate font-mono text-xs text-gray-400">{f.matched?.invoiceNo}{f.matched?.date ? ` · ${f.matched.date}` : ""}{f.matched?.gstin ? ` · ${f.matched.gstin}` : ""}</p>
              </div>
              <span className="text-sm font-semibold tabular-nums text-gray-700">{money(f.taxAmount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
