"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { RefreshCw, Loader2, Radar, Users, FileText, IndianRupee, ShieldCheck } from "lucide-react"
import { inr } from "@/lib/format"
import { Reveal, Card, StatTile, SectionHead, CARD_SHADOW, CountUp } from "@/app/dashboard/_components/ui"
import type { Live2a } from "@/lib/gst/sync2a"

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
    ? new Date(data.lastRefreshed).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : null

  const t = data.totals

  return (
    <div>
      {/* Hero — the page's single headline element. Emerald = live/protected credit. */}
      <Reveal delay={0}>
        <section
          className="relative overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-white px-5 py-5 sm:px-7 sm:py-6"
          style={{ boxShadow: CARD_SHADOW }}
        >
          <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" aria-hidden="true" />
          <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />

          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            {/* Left: live verb + the one hero figure (ITC visible in 2A) */}
            <div className="flex items-start gap-4">
              <span className="relative mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-100 ring-1 ring-emerald-200/60">
                <span className="pulse-ring absolute inset-0 rounded-2xl bg-emerald-400/30" aria-hidden="true" />
                <Radar className="relative h-6 w-6 text-emerald-600" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-sm font-semibold uppercase tracking-wide text-emerald-700">GSTR-2A · live this month</h1>
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                </div>
                <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-4xl">
                  <CountUp value={t.tax} />
                  <span className="ml-1.5 text-base font-normal text-gray-500">of credit in 2A</span>
                </p>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                  Vendor invoices for <span className="font-semibold text-gray-700">{data.label ?? "this period"}</span> as they
                  land — updated daily as your suppliers file their GSTR-1, ahead of your 2B.
                </p>
              </div>
            </div>

            {/* Right: refresh CTA + the live caption, stacked */}
            <div className="flex flex-col items-start gap-3 sm:items-end">
              <button
                onClick={handleRefresh}
                disabled={refreshing || demo}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white/80 px-4 py-2 text-sm font-medium text-emerald-700 shadow-sm transition-all hover:border-emerald-300 hover:bg-white disabled:opacity-60"
              >
                {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                {refreshing ? "Refreshing…" : "Refresh"}
              </button>
              {refreshed ? (
                <p className="text-xs leading-relaxed text-gray-500 sm:text-right">refreshed {refreshed}</p>
              ) : null}
            </div>
          </div>
        </section>
      </Reveal>

      {err && (
        <Reveal delay={60}>
          <p className="mt-4 text-sm text-red-700">{err}</p>
        </Reveal>
      )}

      {/* Period strip — read-only context: which return periods are in the live window,
          so the current month is reachable/visible even before any supplier files (0 docs).
          Only the period sync2a actively writes is selected server-side. */}
      {data.eligible.length > 1 && (
        <Reveal delay={90}>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Periods</span>
            {data.eligible.map((p) => {
              const active = p.period === data.period
              return (
                <span
                  key={p.period}
                  aria-current={active ? "true" : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-gray-200 bg-white text-gray-500"
                  }`}
                >
                  {active && (
                    <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                      <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    </span>
                  )}
                  {p.label}
                  <span className={`tabular-nums ${active ? "text-emerald-500" : "text-gray-400"}`}>
                    {p.docs > 0 ? `${p.docs} inv` : "no docs yet"}
                  </span>
                </span>
              )
            })}
          </div>
        </Reveal>
      )}

      {data.empty ? (
        <Reveal delay={120}>
          <Card className="mt-5 px-6 py-16 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-100">
              <Radar className="h-6 w-6 text-gray-400" />
            </div>
            <p className="text-sm font-semibold text-gray-900">No vendor invoices in 2A yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-gray-500">
              As your suppliers file their GSTR-1 for {data.label ?? "this period"}, their invoices will appear here —
              checked daily.
            </p>
          </Card>
        </Reveal>
      ) : (
        <>
          {/* KPI tiles */}
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Reveal delay={120}>
              <StatTile label="Suppliers" value={t.suppliers} icon={Users} />
            </Reveal>
            <Reveal delay={180}>
              <StatTile label="Invoices" value={t.docs} icon={FileText} />
            </Reveal>
            <Reveal delay={240}>
              <StatTile label="Taxable value" value={inr(t.taxable)} icon={IndianRupee} />
            </Reveal>
            <Reveal delay={300}>
              <StatTile label="Tax (ITC in 2A)" value={inr(t.tax)} icon={ShieldCheck} tone="emerald" />
            </Reveal>
          </div>

          {/* Supplier table */}
          <div className="mt-6">
            <Reveal delay={360}>
              <SectionHead
                title="Suppliers"
                count={t.suppliers}
                subtitle="Who has filed against you this period, biggest credit first."
              />
            </Reveal>

            <Reveal delay={420}>
              <Card className="overflow-hidden">
                {/* Column header */}
                <div className="flex items-center border-b border-gray-100 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                  <span className="flex-1">Supplier</span>
                  <span className="hidden w-20 text-right sm:block">Invoices</span>
                  <span className="hidden w-28 text-right md:block">Taxable</span>
                  <span className="w-28 text-right">Tax</span>
                  <span className="hidden w-24 text-right lg:block">Filed</span>
                </div>

                {data.suppliers.map((s, i) => (
                  <div
                    key={s.gstin + i}
                    className="reveal flex items-center px-5 py-3 transition-colors hover:bg-gray-50/60"
                    style={{ animationDelay: `${480 + Math.min(i, 12) * 60}ms` }}
                    data-ai-ref={`2A supplier ${s.name} (${s.gstin}) — ${s.invoiceCount} invoice${s.invoiceCount === 1 ? "" : "s"}, taxable ${inr(s.taxable)}, tax ${inr(s.tax)}${s.lastFiled ? `, last filed ${s.lastFiled}` : ""}`}
                    title="Click to reference in Reakon AI"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-900">{s.name}</p>
                      <p className="truncate font-mono text-xs text-gray-400">{s.gstin}</p>
                    </div>
                    <span className="hidden w-20 text-right text-sm tabular-nums text-gray-600 sm:block">{s.invoiceCount}</span>
                    <span className="hidden w-28 text-right text-sm tabular-nums text-gray-600 md:block">{inr(s.taxable)}</span>
                    <span className="w-28 text-right text-sm font-semibold tabular-nums text-gray-900">{inr(s.tax)}</span>
                    <span className="hidden w-24 text-right text-xs tabular-nums text-gray-400 lg:block">{s.lastFiled ?? "—"}</span>
                  </div>
                ))}

                {/* Footer total — renders the stored sum-then-round column totals so the
                    displayed total agrees with the "Tax (ITC in 2A)" KPI by construction
                    (per-row inr() values are each rounded, so they can differ by ₹1). */}
                <div className="flex items-center border-t border-gray-100 bg-gray-50/60 px-5 py-3">
                  <span className="flex-1 text-sm font-semibold text-gray-900">Total</span>
                  <span className="hidden w-20 text-right text-sm font-semibold tabular-nums text-gray-900 sm:block">{t.docs}</span>
                  <span className="hidden w-28 text-right text-sm font-semibold tabular-nums text-gray-900 md:block">{inr(t.taxable)}</span>
                  <span className="w-28 text-right text-sm font-semibold tabular-nums text-emerald-700">{inr(t.tax)}</span>
                  <span className="hidden w-24 text-right lg:block" />
                </div>
              </Card>
            </Reveal>
          </div>
        </>
      )}
    </div>
  )
}
