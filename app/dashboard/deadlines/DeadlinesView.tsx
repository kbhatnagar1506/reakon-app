// Deadlines dashboard — every GST clock the taxpayer runs against, classified by
// date into overdue / this-week / upcoming / later. Pure server component (no
// interactivity): days-left is precomputed by the engine, so no client date math.

import Link from "next/link"
import {
  CalendarClock, AlertTriangle, Clock, CheckCircle2, ArrowRight,
  FileUp, Receipt, Inbox, ShieldCheck, IndianRupee, type LucideIcon,
} from "lucide-react"
import { inr } from "@/lib/format"
import { fmtIstDate } from "@/lib/ist"
import { Reveal, StatTile } from "@/app/dashboard/_components/ui"
import type { DeadlineItem, DeadlineKind, DeadlineUrgency, DeadlinesView as ViewData } from "@/lib/gst/deadlines"

const CARD_SHADOW = "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)"

const KIND_META: Record<DeadlineKind, { icon: LucideIcon; tag: string }> = {
  gstr1:        { icon: FileUp,      tag: "GSTR-1" },
  gstr3b:       { icon: Receipt,     tag: "GSTR-3B" },
  ims:          { icon: Inbox,       tag: "IMS" },
  itc_164:      { icon: ShieldCheck, tag: "Sec 16(4)" },
  reversal_180: { icon: IndianRupee, tag: "180-day" },
}

const URGENCY_META: Record<DeadlineUrgency, {
  label: string; icon: LucideIcon; chip: string; ring: string; iconCls: string; bar: string
}> = {
  overdue:  { label: "Overdue",       icon: AlertTriangle, chip: "bg-red-50 text-red-700 border-red-200",       ring: "border-red-200",   iconCls: "text-red-600",     bar: "bg-red-500" },
  due_soon: { label: "This week",     icon: Clock,         chip: "bg-amber-50 text-amber-700 border-amber-200", ring: "border-amber-200", iconCls: "text-amber-600",   bar: "bg-amber-500" },
  upcoming: { label: "Upcoming",      icon: CalendarClock, chip: "bg-blue-50 text-blue-700 border-blue-200",    ring: "border-blue-100",  iconCls: "text-blue-600",    bar: "bg-blue-500" },
  later:    { label: "Later",         icon: CalendarClock, chip: "bg-gray-50 text-gray-600 border-gray-200",    ring: "border-gray-100",  iconCls: "text-gray-400",    bar: "bg-gray-300" },
}

function relDays(daysLeft: number): string {
  if (daysLeft < 0) return `${Math.abs(daysLeft)}d overdue`
  if (daysLeft === 0) return "due today"
  if (daysLeft === 1) return "due tomorrow"
  return `in ${daysLeft} days`
}

function DeadlineRow({ item }: { item: DeadlineItem }) {
  const km = KIND_META[item.kind]
  const um = URGENCY_META[item.urgency]
  const Icon = km.icon
  const aiRef = `${km.tag} deadline: ${item.title} — due ${fmtIstDate(item.dueDate)} (${relDays(item.daysLeft)})${item.amount != null && item.amount > 0 ? `, ${inr(item.amount)} at stake` : ""}. ${item.subtitle}`
  return (
    <div className="flex items-start gap-3 px-4 py-3.5 sm:px-5" data-ai-ref={aiRef} title="Click to reference in Reakon AI">
      <span className={`mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-gray-50 ${um.iconCls}`}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500">{km.tag}</span>
          <p className="text-sm font-medium text-gray-900">{item.title}</p>
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{item.subtitle}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="text-gray-500">{fmtIstDate(item.dueDate)}</span>
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 font-medium ${um.chip}`}>{relDays(item.daysLeft)}</span>
          {item.amount != null && item.amount > 0 && (
            <span className="font-semibold text-gray-700">{inr(item.amount)}</span>
          )}
        </div>
      </div>
      <Link
        href={item.ctaHref}
        className="mt-0.5 hidden flex-shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition-colors hover:border-gray-300 hover:bg-gray-50 hover:text-gray-800 sm:inline-flex"
      >
        {item.ctaLabel} <ArrowRight className="h-3 w-3" />
      </Link>
    </div>
  )
}

function Bucket({ urgency, items }: { urgency: DeadlineUrgency; items: DeadlineItem[] }) {
  if (!items.length) return null
  const um = URGENCY_META[urgency]
  const Icon = um.icon
  return (
    <div className={`overflow-hidden rounded-2xl border bg-white ${um.ring}`} style={{ boxShadow: CARD_SHADOW }}>
      <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-2.5 sm:px-5">
        <Icon className={`h-4 w-4 ${um.iconCls}`} />
        <h2 className="text-sm font-semibold text-gray-900">{um.label}</h2>
        <span className="ml-auto text-xs font-medium text-gray-400">{items.length}</span>
      </div>
      <div className="divide-y divide-gray-50">
        {items.map((it) => <DeadlineRow key={it.id} item={it} />)}
      </div>
    </div>
  )
}

export default function DeadlinesView({ view }: { view: ViewData }) {
  const { buckets, next, counts, totalAtStake } = view

  if (counts.total === 0) {
    return (
      <Reveal className="mt-6">
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 px-5 py-4" style={{ boxShadow: CARD_SHADOW }}>
          <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-emerald-600" />
          <p className="text-sm text-emerald-800">You&apos;re all caught up — no GST deadlines need your attention right now.</p>
        </div>
      </Reveal>
    )
  }

  return (
    <div className="space-y-6">
      {/* Next actionable deadline — the calm hero */}
      {next && (
        <Reveal>
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gradient-to-br from-gray-50 to-white" style={{ boxShadow: CARD_SHADOW }}>
            <div className="flex items-start gap-4 px-5 py-5 sm:px-6">
              <span className="mt-0.5 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-gray-900 text-white">
                <CalendarClock className="h-6 w-6" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Next up</p>
                <p className="mt-0.5 text-base font-semibold text-gray-900">{next.title}</p>
                <p className="mt-0.5 text-sm text-gray-500">
                  {fmtIstDate(next.dueDate)} · <span className="font-medium text-gray-700">{relDays(next.daysLeft)}</span>
                  {next.amount != null && next.amount > 0 ? <> · {inr(next.amount)} at stake</> : null}
                </p>
              </div>
              <Link href={next.ctaHref} className="mt-0.5 hidden flex-shrink-0 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800 sm:inline-flex">
                {next.ctaLabel} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </Reveal>
      )}

      {/* Classification counters */}
      <Reveal delay={60}>
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <StatTile label="Overdue" value={counts.overdue} icon={AlertTriangle} tone={counts.overdue > 0 ? "red" : "gray"} />
          <StatTile label="This week" value={counts.dueSoon} icon={Clock} tone={counts.dueSoon > 0 ? "amber" : "gray"} />
          <StatTile label="At stake" value={inr(totalAtStake)} icon={IndianRupee} tone={totalAtStake > 0 ? "amber" : "gray"} sub="overdue + this week" />
        </div>
      </Reveal>

      {/* Buckets, most urgent first */}
      <Reveal delay={120} className="space-y-4">
        <Bucket urgency="overdue" items={buckets.overdue} />
        <Bucket urgency="due_soon" items={buckets.dueSoon} />
        <Bucket urgency="upcoming" items={buckets.upcoming} />
        <Bucket urgency="later" items={buckets.later} />
      </Reveal>
    </div>
  )
}
