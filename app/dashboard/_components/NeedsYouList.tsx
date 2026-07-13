import Link from "next/link"
import {
  Inbox,
  MessageCircle,
  Store,
  CalendarClock,
  Eye,
  CopyCheck,
  Clock,
  CircleDot,
  ArrowRight,
  type LucideIcon,
} from "lucide-react"
import { inr } from "@/lib/format"
import type { ExceptionCard } from "@/lib/gst/overview-verdict"

/** lucide icon names the aggregator emits → component. Fallback keeps render safe. */
const ICONS: Record<string, LucideIcon> = {
  Inbox,
  MessageCircle,
  Store,
  CalendarClock,
  Eye,
  CopyCheck,
}

/** tone → tile tint (bg / border / icon) + title-accent classes. */
const TONE: Record<
  ExceptionCard["tone"],
  { tile: string; icon: string }
> = {
  info: { tile: "bg-blue-50 border-blue-100", icon: "text-blue-600" },
  success: { tile: "bg-emerald-50 border-emerald-100", icon: "text-emerald-600" },
  warning: { tile: "bg-amber-50 border-amber-100", icon: "text-amber-600" },
  gray: { tile: "bg-gray-50 border-gray-100", icon: "text-gray-500" },
}


export default function NeedsYouList({
  cards,
  recoverableNow,
  atRiskOutside,
  topVendorName,
  nearestDeadline,
}: {
  cards: ExceptionCard[]
  recoverableNow: number
  atRiskOutside: number
  topVendorName: string | null
  nearestDeadline: { label: string; daysLeft: number }
}) {
  // Render nothing if there's nothing the owner needs to do.
  if (cards.length === 0) return null

  const deadlineUrgent = nearestDeadline.daysLeft < 60

  return (
    <section id="needs-you" className="mt-8 scroll-mt-6">
      {/* Heading + count pill + nearest-deadline chip */}
      <div className="flex flex-col gap-2 mb-4 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-lg font-semibold text-gray-900">Needs you</h2>
          <span className="inline-flex items-center justify-center min-w-[1.5rem] h-6 px-2 rounded-full bg-gray-900 text-white text-xs font-semibold">
            {cards.length}
          </span>
        </div>
        <span
          className={`inline-flex min-w-0 items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${
            deadlineUrgent
              ? "bg-amber-50 border border-amber-100 text-amber-700"
              : "bg-gray-50 border border-gray-100 text-gray-600"
          }`}
        >
          <Clock className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="truncate">next deadline · {nearestDeadline.label} · {nearestDeadline.daysLeft} days</span>
        </span>
      </div>

      {/* Ranked exception cards */}
      <div className="flex flex-col gap-3">
        {cards.map((card, i) => {
          const tone = TONE[card.tone]
          const Icon = ICONS[card.icon] ?? CircleDot
          return (
            <Link
              key={card.id}
              href={card.ctaHref}
              className="reveal group flex flex-col gap-3 rounded-2xl bg-white border border-gray-100 px-5 py-4 shadow-[0_1px_3px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.10)] transition-all duration-200 hover:-translate-y-0.5 hover:border-gray-200 hover:shadow-[0_4px_14px_rgba(16,24,40,0.07),0_20px_40px_-14px_rgba(16,24,40,0.18)] sm:flex-row sm:items-center sm:gap-4"
              style={{ animationDelay: `${120 + i * 70}ms` }}
              data-ai-ref={`${card.title} — ${card.body}`}
              title="Click to reference in Reakon AI"
            >
              {/* Tile + text stay side-by-side on every breakpoint */}
              <div className="flex min-w-0 flex-1 items-center gap-4">
                {/* Left rounded tile tinted to the card tone */}
                <div
                  className={`flex-shrink-0 flex items-center justify-center w-12 h-12 rounded-xl border transition-transform duration-200 group-hover:scale-105 ${tone.tile}`}
                >
                  <Icon className={`w-[22px] h-[22px] ${tone.icon}`} />
                </div>

                {/* Title + body */}
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-gray-900 leading-snug">
                    {card.title}
                  </p>
                  <p className="mt-1 text-sm text-gray-600 leading-relaxed">
                    {card.body}
                  </p>
                </div>
              </div>

              {/* One CTA — full-width below on mobile, right-aligned pill at sm+ */}
              <span className="inline-flex w-full flex-shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 whitespace-nowrap transition-all duration-200 group-hover:border-gray-300 group-hover:bg-gray-50 group-hover:text-gray-900 sm:w-auto sm:self-center sm:justify-start">
                {card.ctaLabel}
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </span>
            </Link>
          )
        })}
      </div>

      {/* Quiet recoverable-now line */}
      <p className="mt-4 text-sm text-gray-600">
        Recoverable now: {inr(recoverableNow)} across the items above.
        {atRiskOutside > 0 && (
          <>
            {" "}
            {inr(atRiskOutside)} at risk shown separately — it isn&apos;t in your
            2B until {topVendorName ?? "the vendor"} files.
          </>
        )}
      </p>
    </section>
  )
}
