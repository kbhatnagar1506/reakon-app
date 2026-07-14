// Compact Overview widget — surfaces the nearest GST deadlines and links to the
// full /dashboard/deadlines page. Renders only when something is overdue or due
// this week, so it never clutters a calm overview. Server component.

import Link from "next/link"
import { CalendarClock, AlertTriangle, Clock, ArrowRight } from "lucide-react"
import { inr } from "@/lib/format"
import { fmtIstDate } from "@/lib/ist"
import { Reveal } from "./ui"
import type { DeadlinesView } from "@/lib/gst/deadlines"

const CARD_SHADOW = "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)"

function relDays(d: number): string {
  if (d < 0) return `${Math.abs(d)}d overdue`
  if (d === 0) return "due today"
  if (d === 1) return "due tomorrow"
  return `in ${d} days`
}
// Compact "4 Jul" (drop the year) for the widget's tight rows.
function fmtShort(iso: string): string {
  return fmtIstDate(iso).replace(/\s\d{4}$/, "")
}

export default function DeadlinesWidget({ view }: { view: DeadlinesView }) {
  const urgent = [...view.buckets.overdue, ...view.buckets.dueSoon]
  if (urgent.length === 0) return null

  const top = urgent.slice(0, 3)
  const tone = view.counts.overdue > 0 ? "red" : "amber"
  const HeadIcon = view.counts.overdue > 0 ? AlertTriangle : Clock

  return (
    <Reveal>
      <div className={`mb-6 overflow-hidden rounded-2xl border bg-white ${tone === "red" ? "border-red-200" : "border-amber-200"}`} style={{ boxShadow: CARD_SHADOW }}>
        <div className={`flex items-center gap-2.5 border-b px-4 py-3 sm:px-5 ${tone === "red" ? "border-red-100 bg-red-50/50" : "border-amber-100 bg-amber-50/50"}`}>
          <HeadIcon className={`h-4 w-4 ${tone === "red" ? "text-red-600" : "text-amber-600"}`} />
          <h2 className="text-sm font-semibold text-gray-900">
            {view.counts.overdue > 0 && <>{view.counts.overdue} overdue</>}
            {view.counts.overdue > 0 && view.counts.dueSoon > 0 && " · "}
            {view.counts.dueSoon > 0 && <>{view.counts.dueSoon} due this week</>}
          </h2>
          {view.totalAtStake > 0 && <span className="ml-auto text-xs font-medium text-gray-500">{inr(view.totalAtStake)} at stake</span>}
        </div>
        <div className="divide-y divide-gray-50">
          {top.map((it) => (
            <div
              key={it.id}
              className="flex items-center gap-3 px-4 py-2.5 sm:px-5"
              data-ai-ref={`Deadline: ${it.title} — due ${fmtShort(it.dueDate)} (${relDays(it.daysLeft)})`}
              title="Click to reference in Reakon AI"
            >
              <CalendarClock className="h-4 w-4 flex-shrink-0 text-gray-300" />
              <p className="min-w-0 flex-1 truncate text-sm text-gray-700">{it.title}</p>
              <span className="flex-shrink-0 text-xs text-gray-400">{fmtShort(it.dueDate)}</span>
              <span className={`flex-shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${it.urgency === "overdue" ? "border-red-200 bg-red-50 text-red-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
                {relDays(it.daysLeft)}
              </span>
            </div>
          ))}
        </div>
        <Link href="/dashboard/deadlines" className="flex items-center justify-center gap-1.5 border-t border-gray-100 px-4 py-2.5 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900">
          View all deadlines <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </Reveal>
  )
}
