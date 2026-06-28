import { Check, X, CalendarClock } from "lucide-react"
import type { FilingStatus } from "@/lib/gst/periods"
import { Card, Reveal, SectionHead } from "./ui"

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
    <Reveal delay={120} className="mt-6">
      <SectionHead
        title="Incomplete periods"
        count={filing.incomplete.length}
        subtitle="Months still missing a return or a generated 2B."
      />
      <Card className="overflow-hidden">
        {filing.incomplete.map((p, i) => (
          <div
            key={p.period}
            className={`reveal flex items-center gap-3 px-5 py-3.5 ${i === filing.incomplete.length - 1 ? "" : "border-b border-gray-50"}`}
            style={{ animationDelay: `${120 + Math.min(i, 8) * 60}ms` }}
          >
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl border border-amber-100 bg-amber-50">
              <CalendarClock className="h-4 w-4 text-amber-600" />
            </div>
            <div className="w-24 flex-shrink-0">
              <p className="text-sm font-semibold text-gray-900">{p.label}</p>
              <p className="text-[11px] text-gray-400">FY {p.fy}</p>
            </div>
            <div className="flex flex-1 flex-wrap items-center gap-1.5">
              <Flag ok={p.gstr1Filed} label="GSTR-1" />
              <Flag ok={p.threebFiled} label="3B" />
              <Flag ok={p.twobReady} label="2B" />
            </div>
            {p.reason && <span className="hidden flex-shrink-0 text-right text-xs text-gray-500 sm:block">{p.reason}</span>}
          </div>
        ))}
      </Card>
    </Reveal>
  )
}
