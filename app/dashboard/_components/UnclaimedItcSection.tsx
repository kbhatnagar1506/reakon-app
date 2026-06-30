import { Wallet, ArrowRight } from "lucide-react"
import type { UnclaimedItc, BucketTone } from "@/lib/gst/unclaimed"
import { inr } from "@/lib/format"
import { CARD_SHADOW } from "./ui"

// Rationed tone language: amber = at-risk/deadline, blue = informational,
// gray = neutral/recede. Text on tinted bg uses the 700 shade.
const TONE: Record<BucketTone, { dot: string; ring: string; amt: string; live: boolean }> = {
  amber: { dot: "bg-amber-500", ring: "bg-amber-400/40", amt: "text-amber-700", live: true },
  blue: { dot: "bg-blue-500", ring: "bg-blue-400/40", amt: "text-blue-700", live: true },
  gray: { dot: "bg-gray-300", ring: "bg-gray-300/0", amt: "text-gray-500", live: false },
}

/** One section consolidating every kind of recoverable ITC. */
export default function UnclaimedItcSection({ unclaimed }: { unclaimed: UnclaimedItc }) {
  return (
    <div
      className="mb-6 overflow-hidden rounded-2xl border border-gray-100 bg-white"
      style={{ boxShadow: CARD_SHADOW }}
    >
      {/* Header — headline figure is the most important number, biggest */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4 border-b border-gray-50 px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-100 ring-1 ring-emerald-200/60">
            <Wallet className="h-5 w-5 text-emerald-600" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Unclaimed input credit</h2>
            <p className="mt-0.5 text-sm text-gray-500">Every rupee of ITC you could still recover, in one place.</p>
          </div>
        </div>
        <div className="flex-shrink-0 text-left sm:text-right">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Recoverable now</p>
          <p className="mt-0.5 text-3xl font-semibold tabular-nums text-gray-900">{inr(unclaimed.totalClaimable)}</p>
        </div>
      </div>

      {/* A + B — the buckets that sum to the headline. */}
      <div className="divide-y divide-gray-50">
        {unclaimed.buckets.map((b, i) => {
          const t = TONE[b.tone]
          return (
            <div
              key={b.key}
              className="reveal group flex items-start gap-3.5 px-5 py-4 sm:px-6 transition-colors hover:bg-gray-50/50"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <span className="relative mt-1.5 flex h-2.5 w-2.5 flex-shrink-0">
                {t.live && (
                  <span className={`pulse-ring absolute inline-flex h-full w-full rounded-full ${t.ring}`} aria-hidden="true" />
                )}
                <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${t.dot}`} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-gray-900">{b.label}</p>
                  {b.count != null && (
                    <span className="text-xs text-gray-400">{b.count} {b.count === 1 ? "item" : "items"}</span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-gray-500">{b.detail}</p>
              </div>
              <div className="flex-shrink-0 text-right">
                <p className={`text-lg font-semibold tabular-nums ${t.amt}`}>{inr(b.amount)}</p>
                <p className="mt-0.5 inline-flex items-center gap-0.5 text-xs font-medium text-gray-400 transition-colors group-hover:text-gray-600">
                  {b.cta}
                  <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                </p>
              </div>
            </div>
          )
        })}
      </div>

      {/* C — at risk (vendor hasn't filed). Segregated, recedes: NOT in the headline total. */}
      {unclaimed.atRisk && (
        <div className="reveal flex items-start gap-3.5 border-t border-gray-100 bg-gray-50/60 px-5 py-4 sm:px-6" style={{ animationDelay: "120ms" }}>
          <span className={`mt-1.5 h-2.5 w-2.5 flex-shrink-0 rounded-full ${TONE[unclaimed.atRisk.tone].dot}`} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-gray-600">{unclaimed.atRisk.label}</p>
              {unclaimed.atRisk.count != null && (
                <span className="text-xs text-gray-400">{unclaimed.atRisk.count} {unclaimed.atRisk.count === 1 ? "item" : "items"}</span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-gray-400">{unclaimed.atRisk.detail}</p>
          </div>
          <div className="flex-shrink-0 text-right">
            <p className={`text-base font-semibold tabular-nums ${TONE[unclaimed.atRisk.tone].amt}`}>{inr(unclaimed.atRisk.amount)}</p>
            <p className="mt-0.5 text-xs text-gray-400">{unclaimed.atRisk.cta}</p>
          </div>
        </div>
      )}

      {/* Lost footer — deadline passed, fully receded. */}
      {unclaimed.lost > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-gray-100 bg-gray-50/60 px-5 py-3 sm:px-6 text-xs text-gray-500">
          <span>Lost — Section 16(4) deadline passed</span>
          <span className="font-semibold tabular-nums text-gray-600">{inr(unclaimed.lost)}</span>
        </div>
      )}
    </div>
  )
}
