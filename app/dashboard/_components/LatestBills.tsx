import Link from "next/link"
import { FileText, ArrowUpRight } from "lucide-react"
import { inr } from "@/lib/format"
import type { LatestBill } from "@/lib/documents"

/** Compact "how long ago" for the bill caption. */
function rel(iso: string): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ""
  const mins = Math.round((Date.now() - then) / 60000)
  if (mins < 1) return "just now"
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.round(hrs / 24)
  if (days < 30) return `${days}d ago`
  return `${Math.round(days / 30)}mo ago`
}

export default function LatestBills({ bills }: { bills: LatestBill[] }) {
  return (
    <div
      className="reveal overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-[0_1px_3px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.10)]"
      style={{ animationDelay: "160ms" }}
    >
      <div className="flex items-center justify-between border-b border-gray-50 px-4 py-3.5">
        <h3 className="text-[15px] font-semibold text-gray-900">Latest bills</h3>
        <Link
          href="/dashboard/documents"
          className="inline-flex items-center gap-0.5 text-xs font-medium text-gray-400 transition-colors hover:text-gray-700"
        >
          View all <ArrowUpRight className="h-3 w-3" />
        </Link>
      </div>

      {bills.length === 0 ? (
        <div className="px-4 py-12 text-center">
          <p className="text-sm leading-relaxed text-gray-400">
            Forward a bill to Reakon on WhatsApp and it&apos;ll land here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-gray-50">
          {bills.map((b) => (
            <Link
              key={b.id}
              href="/dashboard/documents"
              className="group flex items-center gap-3.5 px-3.5 py-3 transition-colors hover:bg-gray-50/70"
            >
              <div className="relative h-[72px] w-[72px] flex-shrink-0 overflow-hidden rounded-xl border border-gray-100 bg-gray-50">
                {b.isImage && b.thumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={b.thumbUrl}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center">
                    <FileText className="h-7 w-7 text-gray-300" />
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-gray-900">{b.vendor ?? "Bill"}</p>
                <p className="mt-1 text-[13px] font-medium text-gray-700 tabular-nums">
                  {b.amount != null ? inr(b.amount) : "—"}
                </p>
                <p className="mt-0.5 text-xs text-gray-400">{rel(b.createdAt)}</p>
              </div>

              {b.blocked && (
                <span className="flex-shrink-0 self-start rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                  17(5)
                </span>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
