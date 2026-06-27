"use client"

import { useMemo, useState } from "react"
import { Users, AlertTriangle, CheckCircle2, FileWarning, Calendar, TrendingDown } from "lucide-react"
import { inr } from "@/lib/format"

type VendorStatus = "at_risk" | "unbooked_only" | "ok"
interface VendorRow {
  gstin: string | null
  name: string
  invoiceCount: number
  totalTax: number
  atRiskCount: number
  atRiskTax: number
  unbookedCount: number
  matchedCount: number
  lastActivity: string | null
  lastActivityKey: number
  status: VendorStatus
}
interface VendorsView {
  vendors: VendorRow[]
  totals: { vendors: number; atRiskVendors: number; atRiskTax: number; atRiskInvoices: number }
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
function fmtDate(s: string | null): string {
  if (!s) return "—"
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return `${Number(m[3])} ${MON[Number(m[2]) - 1]} ${m[1]}`
  m = /^(\d{2})-(\d{2})-(\d{4})/.exec(s)
  if (m) return `${Number(m[1])} ${MON[Number(m[2]) - 1]} ${m[3]}`
  return s // already a label like "Mar 2026"
}

const STATUS: Record<VendorStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  at_risk: { label: "Hasn’t filed · at risk", cls: "bg-red-50 text-red-700 border-red-100", Icon: AlertTriangle },
  unbooked_only: { label: "Filed · no bill from you", cls: "bg-gray-50 text-gray-600 border-gray-200", Icon: FileWarning },
  ok: { label: "Filed & matched", cls: "bg-emerald-50 text-emerald-700 border-emerald-100", Icon: CheckCircle2 },
}

const CARD_SHADOW = "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)"

export default function VendorsView({ view }: { view: VendorsView }) {
  const [sort, setSort] = useState<"date" | "risk">("date")

  const vendors = useMemo(() => {
    const v = [...view.vendors]
    if (sort === "date") v.sort((a, b) => b.lastActivityKey - a.lastActivityKey || b.atRiskTax - a.atRiskTax)
    else v.sort((a, b) => b.atRiskTax - a.atRiskTax || b.totalTax - a.totalTax)
    return v
  }, [view.vendors, sort])

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold text-gray-900">Vendors</h1>
        <p className="text-sm text-gray-500 mt-1">
          Every supplier across your bills and GSTR-2B/2A — who&apos;s filed, who hasn&apos;t, and how much credit each
          one is holding up.
        </p>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        <div className="rounded-2xl bg-white border border-gray-100 px-5 py-4" style={{ boxShadow: CARD_SHADOW }}>
          <div className="flex items-center gap-2 text-xs font-medium text-gray-500 uppercase tracking-wide">
            <Users className="w-3.5 h-3.5" /> Vendors
          </div>
          <p className="text-2xl font-semibold text-gray-900 mt-1">{view.totals.vendors}</p>
        </div>
        <div className="rounded-2xl bg-white border border-gray-100 px-5 py-4" style={{ boxShadow: CARD_SHADOW }}>
          <div className="flex items-center gap-2 text-xs font-medium text-gray-500 uppercase tracking-wide">
            <AlertTriangle className="w-3.5 h-3.5" /> At-risk vendors
          </div>
          <p className="text-2xl font-semibold text-gray-900 mt-1">{view.totals.atRiskVendors}</p>
          <p className="text-xs text-gray-400 mt-1">{view.totals.atRiskInvoices} invoice{view.totals.atRiskInvoices === 1 ? "" : "s"}</p>
        </div>
        <div className="rounded-2xl bg-white border border-gray-100 px-5 py-4" style={{ boxShadow: CARD_SHADOW }}>
          <div className="flex items-center gap-2 text-xs font-medium text-gray-500 uppercase tracking-wide">
            <TrendingDown className="w-3.5 h-3.5" /> ITC at risk
          </div>
          <p className={`text-2xl font-semibold mt-1 ${view.totals.atRiskTax > 0 ? "text-red-600" : "text-gray-900"}`}>
            {inr(view.totals.atRiskTax)}
          </p>
        </div>
      </div>

      {/* Sort toggle */}
      <div className="flex items-center justify-end gap-1 mb-2">
        <span className="text-xs text-gray-400 mr-1">Sort</span>
        {(["date", "risk"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setSort(s)}
            className={`text-xs font-medium px-2.5 py-1 rounded-lg border transition-colors ${
              sort === s ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"
            }`}
          >
            {s === "date" ? (<><Calendar className="inline w-3 h-3 -mt-0.5 mr-1" />Latest</>) : "At risk"}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="rounded-2xl bg-white border border-gray-100 overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
        {vendors.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-gray-500">No vendor activity in the last 12 months yet.</div>
        ) : (
          <div className="divide-y divide-gray-50">
            {vendors.map((v, i) => {
              const st = STATUS[v.status]
              return (
                <div key={(v.gstin ?? v.name) + i} className="flex items-center gap-4 px-5 py-3.5 hover:bg-gray-50/50 transition-colors">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{v.name}</p>
                    <p className="text-xs text-gray-400 font-mono truncate">
                      {v.gstin ?? "no GSTIN"} · {v.invoiceCount} invoice{v.invoiceCount === 1 ? "" : "s"}
                      {v.lastActivity ? ` · ${fmtDate(v.lastActivity)}` : ""}
                    </p>
                  </div>
                  <span className={`hidden sm:inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-md border flex-shrink-0 ${st.cls}`}>
                    <st.Icon className="w-3 h-3" /> {st.label}
                  </span>
                  <div className="text-right flex-shrink-0 w-28">
                    {v.atRiskTax > 0 ? (
                      <>
                        <p className="text-sm font-semibold text-red-600 tabular-nums">{inr(v.atRiskTax)}</p>
                        <p className="text-[11px] text-gray-400">at risk</p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-medium text-gray-700 tabular-nums">{inr(v.totalTax)}</p>
                        <p className="text-[11px] text-gray-400">credit</p>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <p className="text-xs text-gray-400 mt-3">
        At-risk = the vendor hasn&apos;t filed their GSTR-1, so the credit isn&apos;t in your 2B yet. The recovery loop
        will let you nudge these vendors directly over WhatsApp.
      </p>
    </div>
  )
}
