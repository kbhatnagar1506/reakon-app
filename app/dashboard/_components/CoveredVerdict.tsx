"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, RefreshCcw, ShieldCheck, ArrowDown } from "lucide-react"
import { inr } from "@/lib/format"
import type { OverviewVerdict } from "@/lib/gst/overview-verdict"

// Soft elevation matching the rest of the Overview cards.
const CARD_SHADOW = {
  boxShadow: "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)",
} as const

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
      className="inline-flex items-center gap-2 text-sm font-medium px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 disabled:opacity-60 transition-colors"
    >
      {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
      {syncing ? "Syncing…" : "Refresh"}
    </button>
  )

  // ── ALL-CLEAR FACE ───────────────────────────────────────────────────────
  // Nothing needs the user: a full, calm emerald panel.
  if (allClear) {
    return (
      <section className="rounded-2xl border border-emerald-100 bg-emerald-50 px-6 py-8" style={CARD_SHADOW}>
        {error && (
          <p className="mb-4 text-sm text-red-700">{error}</p>
        )}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="mt-1 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-emerald-100">
              <ShieldCheck className="h-6 w-6 text-emerald-600" />
            </span>
            <div>
              <h2 className="text-2xl font-semibold text-emerald-900">You&apos;re covered</h2>
              <p className="mt-1 text-base text-emerald-800">
                <span className="font-semibold">{inr(eligible)}</span> of credit accounted for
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
    <section className="rounded-2xl border border-emerald-100 bg-emerald-50 px-6 py-5" style={CARD_SHADOW}>
      {error && (
        <p className="mb-4 text-sm text-red-700">{error}</p>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        {/* Left: verb + number + honest subline */}
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-emerald-100">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-emerald-700">Reakon is watching your credit</h2>
            <p className="mt-1.5 text-xl text-gray-900">
              <span className="font-semibold">{inr(eligible)}</span>
              <span className="text-gray-600"> of credit</span>
            </p>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-600">{subline}</p>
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
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:text-emerald-800 transition-colors"
        >
          {needsYouCount} {needsYouCount === 1 ? "thing needs" : "things need"} you
          <ArrowDown className="h-3.5 w-3.5" />
        </a>
      )}
    </section>
  )
}
