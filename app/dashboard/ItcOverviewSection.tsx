"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Loader2, RefreshCcw, ShieldCheck, AlertTriangle, ArrowRight } from "lucide-react"

interface PeriodOverview {
  rtnprd: string
  label: string
  supplierCount: number
  totalDocs: number
  totalTaxable: number
  itcAvailable: number
  itcUnavailable: number
}

interface ItcOverview {
  periods: PeriodOverview[]
  totals: {
    months: number
    docs: number
    taxable: number
    itcAvailable: number
    itcUnavailable: number
  }
  latestPeriod: string | null
}

/** ₹ with Indian grouping, no decimals for headline figures. */
function inr(n: number, decimals = 0): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR",
    minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  }).format(n)
}

export default function ItcOverviewSection({ initial, demo = false, basePath = "/dashboard" }: {
  initial: ItcOverview; demo?: boolean; basePath?: string
}) {
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { periods, totals } = initial
  const hasData = periods.length > 0

  async function refresh() {
    setSyncing(true)
    setError(null)
    try {
      const res = await fetch("/api/gst/sync", { method: "POST" })
      const body = await res.json()
      if (!res.ok) {
        setError(body.error ?? "Sync failed. Please try again.")
      } else {
        router.refresh()
      }
    } catch {
      setError("Network error. Please try again.")
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="mt-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Input Tax Credit — last 12 months</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            From your GSTR-2B (supplier-filed inward supplies).
          </p>
        </div>
        {!demo && (
          <button
            onClick={refresh}
            disabled={syncing}
            className="inline-flex items-center gap-2 text-sm font-medium px-3.5 py-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-60 transition-colors"
          >
            {syncing
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : <RefreshCcw className="w-4 h-4" />}
            {syncing ? "Syncing…" : hasData ? "Refresh" : "Sync now"}
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!hasData ? (
        <div className="rounded-2xl border border-gray-100 shadow-sm bg-gray-50 px-5 py-8 text-center">
          <ShieldCheck className="w-8 h-8 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-gray-600">
            No 2B data yet. Click <span className="font-medium">Sync now</span> to pull the last 12 months.
          </p>
        </div>
      ) : (
        <>
          {/* Headline cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
            <div className="rounded-2xl border border-gray-100 shadow-sm bg-white px-5 py-4">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">ITC available</p>
              <p className="text-2xl font-semibold text-gray-900 mt-1">{inr(totals.itcAvailable)}</p>
              <p className="text-xs text-gray-400 mt-1">across {totals.months} months</p>
            </div>
            <div className="rounded-2xl border border-gray-100 shadow-sm bg-white px-5 py-4">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Invoices</p>
              <p className="text-2xl font-semibold text-gray-900 mt-1">{totals.docs.toLocaleString("en-IN")}</p>
              <p className="text-xs text-gray-400 mt-1">taxable {inr(totals.taxable)}</p>
            </div>
            <div className="rounded-2xl border border-gray-100 shadow-sm bg-white px-5 py-4">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">ITC not available</p>
              <p className="text-2xl font-semibold text-gray-900 mt-1">{inr(totals.itcUnavailable)}</p>
              <p className="text-xs text-gray-400 mt-1">flagged by GSTN on 2B</p>
            </div>
          </div>

          {/* Recent periods preview (top 3) + link to full tracking */}
          <div className="rounded-2xl border border-gray-100 shadow-sm bg-white overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-100">
                  <th className="px-5 py-3">Period</th>
                  <th className="px-5 py-3 text-right">Invoices</th>
                  <th className="px-5 py-3 text-right">ITC available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {periods.slice(0, 3).map((p) => (
                  <tr key={p.rtnprd} className="hover:bg-gray-50/50">
                    <td className="px-5 py-3 font-medium text-gray-900">{p.label}</td>
                    <td className="px-5 py-3 text-right text-gray-600">{p.totalDocs}</td>
                    <td className="px-5 py-3 text-right font-medium text-gray-900">{inr(p.itcAvailable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Link href={`${basePath}/credit`}
              className="flex items-center justify-center gap-1.5 px-5 py-3 text-sm font-medium text-gray-700 hover:text-black hover:bg-gray-50 border-t border-gray-100 transition-colors">
              View full ITC tracking <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </>
      )}
    </div>
  )
}
