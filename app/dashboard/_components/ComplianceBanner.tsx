import { AlertTriangle } from "lucide-react"
import type { FilingStatus } from "@/lib/gst/periods"
import { inr } from "@/lib/format"

/** Surfaces the "3B backlog → 2B paused" state. Renders nothing when caught up. */
export default function ComplianceBanner({ filing, pastCutoffTax, latestPeriodLabel }: {
  filing: FilingStatus; pastCutoffTax?: number; latestPeriodLabel?: string
}) {
  if (!filing.backlog) return null
  const b = filing.backlog
  const paused = b.twobPaused.length
  return (
    <div className="reveal mb-6 flex items-start gap-3 px-5 py-4 rounded-2xl bg-red-50 border border-red-200">
      <AlertTriangle className="w-5 h-5 text-red-500 mt-0.5 flex-shrink-0" />
      <div className="text-sm text-red-900">
        <p className="font-semibold">GSTR-3B pending since {b.firstUnfiledLabel}</p>
        <p className="mt-1 text-red-800/90 leading-relaxed">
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
  )
}
