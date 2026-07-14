import { ChevronDown } from "lucide-react"
import { inr } from "@/lib/format"
import type { OverviewVerdict } from "@/lib/gst/overview-verdict"

// The recessive "how we got here" section that sits below the fold, under the
// hero + needs-you cards. No urgency, no color — a calm gray panel that lets the
// owner audit the eligible figure, then a quiet recent-periods table and the
// paused-month chips. Pure server component: the collapse is a native <details>,
// so there is no client JS.

// Props are exactly the three OverviewVerdict slices this view owns, plus the
// headline figure — derived from the aggregator type so they can never drift.
const SOFT_SHADOW = "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)"

export default function OverviewBreakdown({
  breakdown,
  periods,
  pausedPeriods,
  eligible,
}: {
  breakdown: OverviewVerdict["breakdown"]
  periods: OverviewVerdict["periods"]
  pausedPeriods: OverviewVerdict["pausedPeriods"]
  eligible: number
}) {
  const { grossAvailable, itcUnavailable, blockedInPortal } = breakdown

  return (
    <div className="reveal mt-8 space-y-4" style={{ animationDelay: "200ms" }}>
      {/* ── Collapsed breakdown: "How we got to ₹{eligible}" ──
          Reconciles exactly: grossAvailable − blockedInPortal = eligible. */}
      <details className="group rounded-2xl border border-gray-100 bg-gray-50/60">
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3.5 text-sm font-medium text-gray-700 [&::-webkit-details-marker]:hidden">
          <span>How we got to {inr(eligible)}</span>
          <ChevronDown className="h-4 w-4 text-gray-400 transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-gray-100 px-5 py-4">
          <dl className="space-y-2.5 text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-gray-600">Available in your 2B / 2A</dt>
              <dd className="font-medium text-gray-900 tabular-nums">{inr(grossAvailable)}</dd>
            </div>
            {blockedInPortal > 0 && (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-gray-600">
                  {inr(blockedInPortal)} blocked under 17(5) — in your 2B but not claimable by law
                </dt>
                <dd className="font-medium text-gray-500 tabular-nums">−{inr(blockedInPortal)}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-4 border-t border-gray-200/70 pt-2.5">
              <dt className="font-medium text-gray-700">What you can claim</dt>
              <dd className="font-semibold text-gray-900 tabular-nums">{inr(eligible)}</dd>
            </div>
            {itcUnavailable > 0 && (
              <p className="pt-1 text-xs text-gray-400">
                Separately, GSTN flagged {inr(itcUnavailable)} in your 2B as ineligible — already excluded above.
              </p>
            )}
          </dl>
        </div>
      </details>

      {/* ── Quiet recent-periods table (top 3) — reuses ItcOverviewSection styling ── */}
      {periods.length > 0 && (
        <div
          className="overflow-hidden rounded-2xl border border-gray-100 bg-white"
          style={{ boxShadow: SOFT_SHADOW }}
        >
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                <th className="px-5 py-3">Period</th>
                <th className="px-5 py-3 text-right">Invoices</th>
                <th className="px-5 py-3 text-right">ITC available</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {periods.map((p) => (
                <tr
                  key={p.label}
                  className="hover:bg-gray-50/50"
                  data-ai-ref={`${p.label} — ${p.docs} invoice${p.docs === 1 ? "" : "s"}, ITC available ${inr(p.itcAvailable)}`}
                  title="Click to reference in Reakon AI"
                >
                  <td className="px-5 py-3 font-medium text-gray-900">{p.label}</td>
                  <td className="px-5 py-3 text-right text-gray-600">{p.docs}</td>
                  <td className="px-5 py-3 text-right font-medium text-gray-900">
                    {inr(p.itcAvailable)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* ── Paused-month chips (gray, never red) ── */}
      {pausedPeriods.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500">Paused while 3B is pending:</span>
          {pausedPeriods.map((p) => (
            <span
              key={p.label}
              title={p.reason || undefined}
              className="inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600"
            >
              {p.label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
