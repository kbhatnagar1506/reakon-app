import { Check, X } from "lucide-react"
import type { FilingStatus } from "@/lib/gst/periods"

function Flag({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${
      ok ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-gray-50 text-gray-400 border-gray-200"
    }`}>
      {ok ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />} {label}
    </span>
  )
}

/** Shows the expected periods that aren't fully complete — nothing hidden. */
export default function IncompletePeriods({ filing }: { filing: FilingStatus }) {
  if (!filing.incomplete.length) return null
  return (
    <div className="mt-6 rounded-2xl bg-white border border-gray-100 shadow-sm overflow-hidden">
      <div className="px-5 py-3 border-b border-gray-50">
        <h3 className="text-sm font-semibold text-gray-900">Incomplete periods</h3>
        <p className="text-xs text-gray-400 mt-0.5">Months still missing a return or a generated 2B</p>
      </div>
      {filing.incomplete.map((p, i) => (
        <div key={p.period} className={`flex items-center gap-3 px-5 py-3 ${i === filing.incomplete.length - 1 ? "" : "border-b border-gray-50"}`}>
          <div className="w-24 flex-shrink-0">
            <p className="text-sm font-semibold text-gray-900">{p.label}</p>
            <p className="text-[11px] text-gray-400">FY {p.fy}</p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap flex-1">
            <Flag ok={p.gstr1Filed} label="GSTR-1" />
            <Flag ok={p.threebFiled} label="3B" />
            <Flag ok={p.twobReady} label="2B" />
          </div>
          {p.reason && <span className="text-xs text-gray-500 text-right flex-shrink-0 hidden sm:block">{p.reason}</span>}
        </div>
      ))}
    </div>
  )
}
