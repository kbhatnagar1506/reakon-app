import { AlertTriangle } from "lucide-react"
import type { FilingStatus } from "@/lib/gst/periods"
import { inr } from "@/lib/format"

// Same layered elevation as the emerald hero, so the ribbon reads as a peer.
const CARD_SHADOW = {
  boxShadow: "0 1px 3px rgba(16,24,40,0.05), 0 10px 28px -10px rgba(16,24,40,0.12)",
} as const

/** Surfaces the "3B backlog → 2B paused" state. Renders nothing when caught up. */
export default function ComplianceBanner({ filing, pastCutoffTax, latestPeriodLabel }: {
  filing: FilingStatus; pastCutoffTax?: number; latestPeriodLabel?: string
}) {
  if (!filing.backlog) return null
  const b = filing.backlog
  const paused = b.twobPaused.length
  return (
    <div
      className="reveal relative mb-6 overflow-hidden rounded-3xl border border-red-100 bg-gradient-to-br from-red-50 via-red-50/50 to-white px-5 py-5 sm:px-7 sm:py-6"
      style={CARD_SHADOW}
    >
      <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-red-300/15 blur-3xl" aria-hidden="true" />
      <div className="relative flex items-start gap-4">
        <span className="mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-red-100 ring-1 ring-red-200/60">
          <AlertTriangle className="h-6 w-6 text-red-600" />
        </span>
        <div className="text-sm text-red-900">
          <p className="text-base font-semibold text-red-900">GSTR-3B pending since {b.firstUnfiledLabel}</p>
          <p className="mt-1.5 leading-relaxed text-red-800/90">
            {b.labels.length} month{b.labels.length === 1 ? "" : "s"} unfiled ({b.labels.join(", ")}).
            {paused > 0 ? (
              <> Because of this your <span className="font-semibold">GSTR-2B has stopped generating</span> for {paused} of
              them — that input credit can&apos;t be claimed until the returns are filed.</>
            ) : null}{" "}
            File your pending GSTR-3B to unlock it.
          </p>
          {pastCutoffTax && pastCutoffTax > 0 ? (
            <p className="mt-2 text-xs text-red-700/80">
              This is why {inr(pastCutoffTax)} below is stuck, and why your figures stop at {latestPeriodLabel}.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
