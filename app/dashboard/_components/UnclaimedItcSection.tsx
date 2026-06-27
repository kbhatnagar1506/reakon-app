import type { UnclaimedItc, BucketTone } from "@/lib/gst/unclaimed"

function money(n: number): string { return "₹" + Math.round(n).toLocaleString("en-IN") }

const TONE: Record<BucketTone, { dot: string; amt: string }> = {
  amber: { dot: "bg-amber-500", amt: "text-amber-600" },
  blue: { dot: "bg-blue-500", amt: "text-blue-600" },
  gray: { dot: "bg-gray-300", amt: "text-gray-400" },
}

/** One section consolidating every kind of recoverable ITC. */
export default function UnclaimedItcSection({ unclaimed }: { unclaimed: UnclaimedItc }) {
  return (
    <div className="mb-6 rounded-2xl bg-white border border-gray-100 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-50 flex items-end justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Unclaimed input credit</h3>
          <p className="text-xs text-gray-400 mt-0.5">Every rupee of ITC you could still recover, in one place</p>
        </div>
        <div className="text-right flex-shrink-0">
          <p className="text-[10px] text-gray-400 uppercase tracking-wide">Recoverable now</p>
          <p className="text-2xl font-bold text-gray-900 tabular-nums">{money(unclaimed.totalClaimable)}</p>
        </div>
      </div>
      <div className="divide-y divide-gray-50">
        {unclaimed.buckets.map((b) => (
          <div key={b.key} className="flex items-start gap-3 px-5 py-3.5">
            <span className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${TONE[b.tone].dot}`} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-semibold text-gray-900">{b.label}</p>
                {b.count != null && <span className="text-[11px] text-gray-400">{b.count} {b.count === 1 ? "item" : "items"}</span>}
              </div>
              <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{b.detail}</p>
            </div>
            <div className="text-right flex-shrink-0">
              <p className={`text-base font-bold tabular-nums ${TONE[b.tone].amt}`}>{money(b.amount)}</p>
              <p className="text-[11px] text-gray-400">{b.cta}</p>
            </div>
          </div>
        ))}
      </div>
      {unclaimed.atRisk && (
        <div className="px-5 py-3 bg-gray-50/60 border-t border-gray-50 flex items-start gap-3">
          <span className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${TONE[unclaimed.atRisk.tone].dot}`} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-medium text-gray-500">{unclaimed.atRisk.label}</p>
              {unclaimed.atRisk.count != null && <span className="text-[11px] text-gray-400">{unclaimed.atRisk.count} {unclaimed.atRisk.count === 1 ? "item" : "items"}</span>}
            </div>
            <p className="text-xs text-gray-400 mt-0.5 leading-relaxed">{unclaimed.atRisk.detail}</p>
          </div>
          <div className="text-right flex-shrink-0">
            <p className={`text-base font-semibold tabular-nums ${TONE[unclaimed.atRisk.tone].amt}`}>{money(unclaimed.atRisk.amount)}</p>
            <p className="text-[11px] text-gray-400">{unclaimed.atRisk.cta}</p>
          </div>
        </div>
      )}
      {unclaimed.lost > 0 && (
        <div className="px-5 py-2.5 bg-gray-50/60 text-xs text-gray-500 flex items-center justify-between">
          <span>Lost — Section 16(4) deadline passed</span>
          <span className="font-semibold tabular-nums text-gray-600">{money(unclaimed.lost)}</span>
        </div>
      )}
    </div>
  )
}
