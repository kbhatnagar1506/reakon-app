"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Loader2, RefreshCcw, ShieldCheck, AlertTriangle, ArrowRight, FileText, Ban } from "lucide-react"
import { inr } from "@/lib/format"
import { Card, Reveal, SectionHead, StatTile } from "./_components/ui"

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

interface EligibleClaimable {
  eligible: number
  locked: { available: number }
  current: { net: number }
  reductions: { blockedInPortal: number; reversal180: number }
  flagged: { unbookedInWindow: number }
}

export default function ItcOverviewSection({ initial, eligible, demo = false, basePath = "/dashboard" }: {
  initial: ItcOverview; eligible?: EligibleClaimable; demo?: boolean; basePath?: string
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

  const reductions = eligible
    ? eligible.reductions.blockedInPortal + eligible.reductions.reversal180
    : 0

  return (
    <Reveal delay={120} className="mt-6">
      <SectionHead
        title={`Input Tax Credit — last ${totals.months} months`}
        subtitle="From your GSTR-2B (supplier-filed inward supplies)."
        action={
          !demo ? (
            <button
              onClick={refresh}
              disabled={syncing}
              className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 transition-all duration-200 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-60"
            >
              {syncing
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <RefreshCcw className="h-4 w-4 transition-transform duration-200 group-hover:rotate-90" />}
              {syncing ? "Syncing…" : hasData ? "Refresh" : "Sync now"}
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!hasData ? (
        <Card className="bg-gray-50 px-5 py-10 text-center">
          <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-gray-300" />
          <p className="text-sm text-gray-600">
            No 2B data yet. Click <span className="font-medium">Sync now</span> to pull the last 12 months.
          </p>
        </Card>
      ) : (
        <>
          {eligible && eligible.flagged.unbookedInWindow > 0 && (
            <Reveal delay={150}>
              <Link
                href={`${basePath}/reconcile`}
                className="group mb-4 flex items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-blue-800 transition-colors hover:bg-blue-50"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-500" />
                <span>
                  <span className="font-semibold">{inr(eligible.flagged.unbookedInWindow)}</span> of credit is in your
                  2B but we don&apos;t have the bill yet — forward them so we can confirm it&apos;s claimable.
                  <ArrowRight className="ml-1 -mt-0.5 inline h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                </span>
              </Link>
            </Reveal>
          )}

          {/* Headline stat tiles */}
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatTile
              label={eligible ? "ITC eligible to claim" : "ITC available"}
              value={inr(eligible ? eligible.eligible : totals.itcAvailable)}
              tone="emerald"
              icon={ShieldCheck}
              sub={
                eligible && reductions > 0
                  ? <span className="text-amber-600">−{inr(reductions)} blocked / reversed · net of 17(5)</span>
                  : eligible
                    ? `of ${inr(totals.itcAvailable + eligible.current.net)} in 2B / 2A`
                    : `across ${totals.months} months`
              }
            />
            <StatTile
              label="Invoices"
              value={totals.docs.toLocaleString("en-IN")}
              icon={FileText}
              sub={`taxable ${inr(totals.taxable)}`}
            />
            <StatTile
              label="ITC not available"
              value={inr(totals.itcUnavailable)}
              tone={totals.itcUnavailable > 0 ? "amber" : "gray"}
              icon={Ban}
              sub="flagged by GSTN on 2B"
            />
          </div>

          {/* Recent periods preview (top 3) + link to full tracking */}
          <Card interactive className="overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full min-w-[20rem] text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                  <th className="px-5 py-3">Period</th>
                  <th className="px-5 py-3 text-right">Invoices</th>
                  <th className="px-5 py-3 text-right">ITC available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {periods.slice(0, 3).map((p) => (
                  <tr
                    key={p.rtnprd}
                    className="transition-colors hover:bg-gray-50/50"
                    data-ai-ref={`${p.label} — ${p.totalDocs} invoice${p.totalDocs === 1 ? "" : "s"} across ${p.supplierCount} supplier${p.supplierCount === 1 ? "" : "s"}, ITC available ${inr(p.itcAvailable)}${p.itcUnavailable > 0 ? `, ${inr(p.itcUnavailable)} not available` : ""}`}
                    title="Click to reference in Reakon AI"
                  >
                    <td className="px-5 py-3 font-medium text-gray-900">{p.label}</td>
                    <td className="px-5 py-3 text-right tabular-nums text-gray-600">{p.totalDocs}</td>
                    <td className="px-5 py-3 text-right font-medium tabular-nums text-emerald-700">{inr(p.itcAvailable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <Link href={`${basePath}/credit`}
              className="group flex items-center justify-center gap-1.5 border-t border-gray-100 px-5 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-black">
              View full ITC tracking <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          </Card>
        </>
      )}
    </Reveal>
  )
}
