"use client"

// 180-day reversal watch — claimable, unpaid bills whose ITC must be reversed
// if the supplier isn't paid in time (Section 16(2), 2nd proviso). The owner
// clears a row by marking the bill paid, which stops its clock.

import { useState } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle, Clock, Check, Loader2 } from "lucide-react"
import { inr } from "@/lib/format"
import { Reveal } from "./ui"
import { useToast } from "./Toast"
import type { ReversalItem, ReversalWatch as WatchData } from "@/lib/gst/reversal"

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
function fmtDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return iso
  return `${Number(m[3])} ${MON[Number(m[2]) - 1]} ${m[1]}`
}

export default function ReversalWatch({ watch }: { watch: WatchData }) {
  const router = useRouter()
  const toast = useToast()
  const [paid, setPaid] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)

  const overdue = watch.overdue.filter((i) => !paid.has(i.docId))
  const dueSoon = watch.dueSoon.filter((i) => !paid.has(i.docId))
  if (overdue.length === 0 && dueSoon.length === 0) return null

  const total = [...overdue, ...dueSoon].reduce((s, i) => s + i.itcAmount, 0)

  async function markPaid(item: ReversalItem) {
    setBusy(item.docId)
    try {
      const res = await fetch("/api/bills/mark-paid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: item.docId, paid: true }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body.ok) throw new Error(body.error || "Couldn't update")
      setPaid((prev) => new Set(prev).add(item.docId))
      toast.success("Marked as paid", `${item.vendor}'s ITC is safe — clock stopped.`)
      router.refresh()
    } catch (e) {
      toast.error("Couldn't mark paid", e instanceof Error ? e.message : "Try again.")
    } finally {
      setBusy(null)
    }
  }

  function Row({ item, tone }: { item: ReversalItem; tone: "red" | "amber" }) {
    const isBusy = busy === item.docId
    const aiRef = `180-day watch: ${item.vendor}${item.invoiceNo ? ` (${item.invoiceNo})` : ""} dated ${fmtDate(item.invoiceDate)}, ${inr(Math.round(item.itcAmount))} ITC — ${item.daysLeft <= 0 ? `${Math.abs(item.daysLeft)}d overdue to pay` : `${item.daysLeft}d left to pay`}`
    return (
      <div className="flex items-center gap-3 px-4 py-3 sm:px-5" data-ai-ref={aiRef} title="Click to reference in Reakon AI">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-900">{item.vendor}</p>
          <p className="mt-0.5 text-xs text-gray-500">
            {item.invoiceNo ? `${item.invoiceNo} · ` : ""}{fmtDate(item.invoiceDate)}
          </p>
        </div>
        <div className="flex-shrink-0 text-right">
          <p className="text-sm font-semibold text-gray-900">{inr(Math.round(item.itcAmount))}</p>
          <p className={`mt-0.5 text-xs font-medium ${tone === "red" ? "text-red-600" : "text-amber-600"}`}>
            {item.daysLeft <= 0
              ? `${Math.abs(item.daysLeft)}d overdue`
              : `${item.daysLeft}d left`}
          </p>
        </div>
        <button
          onClick={() => markPaid(item)}
          disabled={isBusy}
          className="flex-shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50"
        >
          {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          Mark paid
        </button>
      </div>
    )
  }

  return (
    <Reveal>
      <div
        className="mb-6 overflow-hidden rounded-2xl border border-amber-200 bg-white"
        style={{ boxShadow: "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)" }}
      >
        <div className="flex items-start gap-3 border-b border-amber-100 bg-amber-50/60 px-4 py-3 sm:px-5">
          <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-amber-100">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-gray-900">180-day payment watch</h2>
            <p className="mt-0.5 text-sm text-gray-500">
              {inr(Math.round(total))} of ITC to reverse if these suppliers aren&apos;t paid in time.
            </p>
          </div>
        </div>

        {overdue.length > 0 && (
          <div>
            <div className="flex items-center gap-2 bg-red-50 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-red-600 sm:px-5">
              <AlertTriangle className="h-3.5 w-3.5" /> Reversal due now — pay or reverse this ITC
            </div>
            <div className="divide-y divide-gray-100">
              {overdue.map((i) => <Row key={i.docId} item={i} tone="red" />)}
            </div>
          </div>
        )}

        {dueSoon.length > 0 && (
          <div>
            <div className="flex items-center gap-2 bg-amber-50 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-600 sm:px-5">
              <Clock className="h-3.5 w-3.5" /> Deadline approaching
            </div>
            <div className="divide-y divide-gray-100">
              {dueSoon.map((i) => <Row key={i.docId} item={i} tone="amber" />)}
            </div>
          </div>
        )}

        <div className="border-t border-gray-100 px-4 py-2.5 text-[11px] leading-relaxed text-gray-400 sm:px-5">
          Marking a bill paid stops its 180-day clock. If a supplier still isn&apos;t paid by the deadline, that ITC must be reversed with interest — your CA handles the reversal at filing.
        </div>
      </div>
    </Reveal>
  )
}
