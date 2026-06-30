"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Loader2, RefreshCcw, ShieldCheck, ArrowDown } from "lucide-react"
import { inr } from "@/lib/format"
import type { OverviewVerdict } from "@/lib/gst/overview-verdict"

// Layered soft elevation so the card floats on the #fafafa canvas.
const CARD_SHADOW = {
  boxShadow: "0 1px 3px rgba(16,24,40,0.05), 0 10px 28px -10px rgba(16,24,40,0.12)",
} as const

/** Ease the hero figure up from 0 on mount — respects reduced-motion. */
function useCountUp(target: number, ms = 1000): number {
  const [val, setVal] = useState(0)
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setVal(target)
      return
    }
    let raf = 0
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - t, 3)
      setVal(target * eased)
      if (t < 1) raf = requestAnimationFrame(step)
      else setVal(target)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return val
}

/** Compact "how long ago" for the watching caption — purely presentational. */
function relativeTime(iso: string): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return "just now"
  const mins = Math.round((Date.now() - then) / 60000)
  if (mins < 1) return "just now"
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? "" : "s"} ago`
  const days = Math.round(hrs / 24)
  return `${days} day${days === 1 ? "" : "s"} ago`
}

/** The OverviewVerdict fields the hero consumes. */
type HeroProps = Pick<
  OverviewVerdict,
  | "eligible"
  | "confirmedSlice"
  | "watching"
  | "needsYouCount"
  | "allClear"
> & {
  billsCaptured?: number
}

export default function CoveredVerdict(props: HeroProps) {
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { eligible, confirmedSlice, watching, needsYouCount, allClear } = props
  const shownEligible = useCountUp(eligible)

  async function refresh() {
    setSyncing(true)
    setError(null)
    try {
      const res = await fetch("/api/gst/sync", { method: "POST" })
      const body = await res.json()
      if (!res.ok) {
        setError(body.error ?? "Sync failed. Please try again.")
      } else {
        router.refresh()
      }
    } catch {
      setError("Network error. Please try again.")
    } finally {
      setSyncing(false)
    }
  }

  // confirmedSlice rounds to ~0 → we don't have a bill for almost any of it.
  const almostNone = Math.round(confirmedSlice) <= 1

  const subline = almostNone
    ? "in your 2B / 2A — we don't have bills for almost any of it yet, so forwarding them is your highest-leverage next step."
    : `in your 2B / 2A — we've matched a bill to ${inr(confirmedSlice)} of it so far. Forward the rest so we can confirm it's yours to claim.`

  const updated = watching.updatedAt ? relativeTime(watching.updatedAt) : "just now"
  const periodLabel = watching.latestPeriodLabel ?? "your latest period"

  const RefreshButton = (
    <button
      onClick={refresh}
      disabled={syncing}
      className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-xl border border-emerald-200 bg-white/80 text-emerald-700 shadow-sm hover:bg-white hover:border-emerald-300 disabled:opacity-60 transition-all"
    >
      {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
      {syncing ? "Syncing…" : "Refresh"}
    </button>
  )

  // ── ALL-CLEAR FACE ───────────────────────────────────────────────────────
  // Nothing needs the user: a full, calm emerald panel.
  if (allClear) {
    return (
      <section className="reveal relative overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-white px-5 py-6 sm:px-7 sm:py-9" style={CARD_SHADOW}>
        <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" aria-hidden="true" />
        <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
        {error && (
          <p className="mb-4 text-sm text-red-700">{error}</p>
        )}
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <span className="relative mt-1 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-emerald-100">
              <span className="pulse-ring absolute inset-0 rounded-full bg-emerald-400/40" aria-hidden="true" />
              <ShieldCheck className="relative h-6 w-6 text-emerald-600" />
            </span>
            <div>
              <h2 className="text-2xl font-semibold text-emerald-900">You&apos;re covered</h2>
              <p className="mt-1 text-2xl font-semibold tracking-tight text-emerald-900 tabular-nums">
                {inr(Math.round(shownEligible))} <span className="text-base font-normal text-emerald-800">of credit accounted for</span>
              </p>
              <p className="mt-3 text-sm text-emerald-700/80">
                we&apos;ll ping you on WhatsApp the moment something needs you.
              </p>
            </div>
          </div>
          {RefreshButton}
        </div>
      </section>
    )
  }

  // ── WATCHING STRIP (default) ─────────────────────────────────────────────
  return (
    <section className="reveal relative overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-white px-5 py-5 sm:px-7 sm:py-6" style={CARD_SHADOW}>
      <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" aria-hidden="true" />
      <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
      {error && (
        <p className="relative mb-4 text-sm text-red-700">{error}</p>
      )}

      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        {/* Left: verb + number + honest subline */}
        <div className="flex items-start gap-4">
          <span className="relative mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-100 ring-1 ring-emerald-200/60">
            <span className="pulse-ring absolute inset-0 rounded-2xl bg-emerald-400/30" aria-hidden="true" />
            <ShieldCheck className="relative h-6 w-6 text-emerald-600" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Reakon is watching your credit</h2>
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
            </div>
            <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-4xl">
              {inr(Math.round(shownEligible))}
              <span className="ml-1.5 text-base font-normal text-gray-500">of credit</span>
            </p>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">{subline}</p>
          </div>
        </div>

        {/* Right: caption + refresh, stacked */}
        <div className="flex flex-col items-start gap-3 sm:items-end">
          {RefreshButton}
          <p className="text-xs leading-relaxed text-gray-500 sm:text-right">
            watching {watching.suppliers} suppliers · through {periodLabel} · updated {updated}
          </p>
        </div>
      </div>

      {/* Quiet pivot down to the needs-you list */}
      {needsYouCount > 0 && (
        <a
          href="#needs-you"
          className="group relative mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:text-emerald-800 transition-colors"
        >
          {needsYouCount} {needsYouCount === 1 ? "thing needs" : "things need"} you
          <ArrowDown className="h-3.5 w-3.5 bob" />
        </a>
      )}
    </section>
  )
}
