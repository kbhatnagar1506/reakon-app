"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { RefreshCw, Loader2, Radar } from "lucide-react"
import type { Live2a } from "@/lib/gst/sync2a"

const CARD_SHADOW = "0 1px 3px rgba(0,0,0,0.06), 0 4px 16px -4px rgba(0,0,0,0.10)"

function money(n: number): string {
  return "₹" + Math.round(n).toLocaleString("en-IN")
}

export default function Gstr2aView({ data, demo = false }: { data: Live2a; demo?: boolean }) {
  const router = useRouter()
  const [refreshing, setRefreshing] = useState(false)
  const [err, setErr] = useState("")

  async function handleRefresh() {
    if (demo) return
    setRefreshing(true)
    setErr("")
    try {
      const res = await fetch("/api/gst/2a/sync", { method: "POST" })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || "Refresh failed.")
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Refresh failed.")
    } finally {
      setRefreshing(false)
    }
  }

  const refreshed = data.lastRefreshed
    ? new Date(data.lastRefreshed).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : null

  const t = data.totals

  return (
    <div>
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">GSTR-2A — Live</h1>
          <p className="text-sm text-gray-500 mt-1">
            Vendor invoices as they land this month — updates daily as your suppliers file their GSTR-1, ahead of your 2B.
          </p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={refreshing || demo}
          className="flex-shrink-0 inline-flex items-center gap-2 text-sm font-medium px-4 h-10 rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
          style={{ boxShadow: CARD_SHADOW }}
        >
          {refreshing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {err && <p className="mb-4 text-sm text-red-600">{err}</p>}

      {/* Live banner */}
      <div className="mb-5 flex items-center gap-3 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200">
        <Radar className="w-5 h-5 text-emerald-600 flex-shrink-0" />
        <div className="text-sm text-emerald-900 flex-1">
          <span className="font-semibold">{data.label ?? "Current period"}</span> · live inward view
          {refreshed ? <span className="text-emerald-700"> · refreshed {refreshed}</span> : null}
        </div>
        <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
        </span>
      </div>

      {/* Period strip — shows which return periods are in the live window so the current
          month is reachable/visible even before any supplier has filed (0 docs). Only the
          period sync2a actively writes is selected server-side, so this is read-only
          context, not a data swap; renders only when there's more than one eligible period. */}
      {data.eligible.length > 1 && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mr-1">Periods</span>
          {data.eligible.map((p) => {
            const active = p.period === data.period
            return (
              <span
                key={p.period}
                aria-current={active ? "true" : undefined}
                className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full border transition-colors ${
                  active
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-white text-gray-500 border-gray-200"
                }`}
              >
                {p.label}
                <span className={`tabular-nums ${active ? "text-emerald-500" : "text-gray-400"}`}>
                  {p.docs > 0 ? `${p.docs} inv` : "no docs yet"}
                </span>
              </span>
            )
          })}
        </div>
      )}

      {data.empty ? (
        <div className="rounded-2xl bg-white py-16 px-6 text-center" style={{ boxShadow: CARD_SHADOW }}>
          <div className="w-12 h-12 rounded-2xl bg-gray-100 flex items-center justify-center mx-auto mb-4">
            <Radar className="w-6 h-6 text-gray-400" />
          </div>
          <p className="text-sm font-semibold text-gray-900">No vendor invoices in 2A yet</p>
          <p className="text-sm text-gray-500 mt-1 max-w-sm mx-auto">
            As your suppliers file their GSTR-1 for {data.label ?? "this period"}, their invoices will appear here —
            checked daily.
          </p>
        </div>
      ) : (
        <>
          {/* KPI row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
            <Kpi label="Suppliers" value={String(t.suppliers)} />
            <Kpi label="Invoices" value={String(t.docs)} />
            <Kpi label="Taxable value" value={money(t.taxable)} />
            <Kpi label="Tax (ITC in 2A)" value={money(t.tax)} accent />
          </div>

          {/* Supplier table */}
          <div className="rounded-2xl bg-white overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
            <div className="flex items-center px-5 py-2.5 border-b border-gray-100 text-[11px] font-semibold text-gray-400 uppercase tracking-wide">
              <span className="flex-1">Supplier</span>
              <span className="w-20 text-right hidden sm:block">Invoices</span>
              <span className="w-28 text-right hidden md:block">Taxable</span>
              <span className="w-28 text-right">Tax</span>
              <span className="w-24 text-right hidden lg:block">Filed</span>
            </div>
            {data.suppliers.map((s, i) => (
              <div key={s.gstin + i} className={`flex items-center px-5 py-3 ${i === data.suppliers.length - 1 ? "" : "border-b border-gray-50"} hover:bg-gray-50/60 transition-colors`}>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{s.name}</p>
                  <p className="text-xs text-gray-400 font-mono truncate">{s.gstin}</p>
                </div>
                <span className="w-20 text-right text-sm text-gray-600 tabular-nums hidden sm:block">{s.invoiceCount}</span>
                <span className="w-28 text-right text-sm text-gray-600 tabular-nums hidden md:block">{money(s.taxable)}</span>
                <span className="w-28 text-right text-sm font-semibold text-gray-900 tabular-nums">{money(s.tax)}</span>
                <span className="w-24 text-right text-xs text-gray-400 tabular-nums hidden lg:block">{s.lastFiled ?? "—"}</span>
              </div>
            ))}
            {/* Footer total — renders the stored sum-then-round column totals so the
                displayed total agrees with the "Tax (ITC in 2A)" KPI by construction
                (per-row money() values are each rounded, so they can differ by ₹1). */}
            <div className="flex items-center px-5 py-3 border-t border-gray-100 bg-gray-50/60">
              <span className="flex-1 text-sm font-semibold text-gray-900">Total</span>
              <span className="w-20 text-right text-sm font-semibold text-gray-900 tabular-nums hidden sm:block">{t.docs}</span>
              <span className="w-28 text-right text-sm font-semibold text-gray-900 tabular-nums hidden md:block">{money(t.taxable)}</span>
              <span className="w-28 text-right text-sm font-semibold text-gray-900 tabular-nums">{money(t.tax)}</span>
              <span className="w-24 text-right hidden lg:block" />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function Kpi({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-white px-4 py-3" style={{ boxShadow: CARD_SHADOW }}>
      <p className="text-[10px] text-gray-400 uppercase tracking-wide">{label}</p>
      <p className={`text-lg font-bold tabular-nums mt-0.5 ${accent ? "text-emerald-600" : "text-gray-900"}`}>{value}</p>
    </div>
  )
}
