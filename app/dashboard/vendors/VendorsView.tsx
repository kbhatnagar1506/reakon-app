"use client"

import { useMemo, useState } from "react"
import { Users, AlertTriangle, CheckCircle2, FileWarning, Calendar, TrendingDown, Send, Loader2, Check, Ban, Search } from "lucide-react"
import { inr } from "@/lib/format"

type VendorStatus = "at_risk" | "blocked" | "unbooked_only" | "ok"
interface VendorContact {
  phone: string | null
  email: string | null
  optedOut: boolean
  lastNudgedAt: string | null
  nudgeCount: number
}
interface VendorRow {
  key: string
  gstin: string | null
  name: string
  invoiceCount: number
  totalTax: number
  atRiskCount: number
  atRiskTax: number
  blockedTax: number
  blockedCount: number
  unbookedCount: number
  matchedCount: number
  lastActivity: string | null
  lastActivityKey: number
  reprInvoiceNo: string | null
  reprInvoiceDate: string | null
  contact: VendorContact | null
  status: VendorStatus
}
interface VendorsView {
  vendors: VendorRow[]
  totals: { vendors: number; atRiskVendors: number; atRiskTax: number; atRiskInvoices: number; blockedTax: number }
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
  blocked: { label: "Blocked · 17(5)", cls: "bg-amber-50 text-amber-700 border-amber-100", Icon: Ban },
  unbooked_only: { label: "Filed · no bill from you", cls: "bg-gray-50 text-gray-600 border-gray-200", Icon: FileWarning },
  ok: { label: "Filed & matched", cls: "bg-emerald-50 text-emerald-700 border-emerald-100", Icon: CheckCircle2 },
}

const SEGMENTS = [
  { key: "at_risk", label: "At-risk" },
  { key: "unbooked_only", label: "Unbooked" },
  { key: "blocked", label: "Blocked" },
  { key: "ok", label: "Filed" },
  { key: "all", label: "All" },
] as const
type Segment = (typeof SEGMENTS)[number]["key"]

const CARD_SHADOW = "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)"

function NudgeButton({ v }: { v: VendorRow }) {
  const recentlyNudged = v.contact?.lastNudgedAt
    ? Date.now() - new Date(v.contact.lastNudgedAt).getTime() < 7 * 86_400_000
    : false
  const [phase, setPhase] = useState<"idle" | "input" | "sending" | "sent">(recentlyNudged ? "sent" : "idle")
  const [phone, setPhone] = useState("")
  const [err, setErr] = useState<string | null>(null)

  if (!v.reprInvoiceNo) return null
  if (v.contact?.optedOut) return <span className="text-[11px] text-gray-400">opted out</span>
  if (phase === "sent") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600">
        <Check className="w-3 h-3" /> reminded
      </span>
    )
  }

  const hasPhone = !!v.contact?.phone

  async function send(p?: string) {
    setPhase("sending")
    setErr(null)
    try {
      const res = await fetch("/api/vendors/nudge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorGstin: v.gstin,
          vendorName: v.name,
          phone: p,
          invoiceNo: v.reprInvoiceNo,
          invoiceDate: fmtDate(v.reprInvoiceDate),
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (res.ok && body.ok) setPhase("sent")
      else { setErr(body.error ?? "Failed"); setPhase(hasPhone ? "idle" : "input") }
    } catch {
      setErr("Network error")
      setPhase(hasPhone ? "idle" : "input")
    }
  }

  if (phase === "input") {
    return (
      <div className="flex items-center gap-1">
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="WhatsApp no."
          className="w-24 text-xs px-2 py-1 rounded-md border border-gray-200 focus:outline-none focus:border-gray-400"
        />
        <button
          disabled={phone.trim().length < 8}
          onClick={() => send(phone.trim())}
          className="text-xs font-medium px-2 py-1 rounded-md bg-gray-900 text-white disabled:opacity-40"
        >
          Send
        </button>
        {err && <span className="text-[11px] text-red-500 max-w-[110px]">{err}</span>}
      </div>
    )
  }

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={() => (hasPhone ? send() : setPhase("input"))}
        disabled={phase === "sending"}
        className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
      >
        {phase === "sending" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
        {hasPhone ? "Nudge" : "Add number"}
      </button>
      {err && <span className="text-[11px] text-red-500 max-w-[110px]">{err}</span>}
    </div>
  )
}

export default function VendorsView({ view }: { view: VendorsView }) {
  const [sort, setSort] = useState<"date" | "risk">("date")
  const [seg, setSeg] = useState<Segment>("at_risk")
  const [q, setQ] = useState("")

  const counts = useMemo(() => {
    const c: Record<string, number> = { at_risk: 0, blocked: 0, unbooked_only: 0, ok: 0, all: view.vendors.length }
    for (const v of view.vendors) c[v.status] = (c[v.status] ?? 0) + 1
    return c
  }, [view.vendors])

  const vendors = useMemo(() => {
    let v = [...view.vendors]
    if (seg !== "all") v = v.filter((x) => x.status === seg)
    const query = q.trim().toLowerCase()
    if (query) v = v.filter((x) => x.name.toLowerCase().includes(query) || (x.gstin ?? "").toLowerCase().includes(query))
    if (sort === "date") v.sort((a, b) => b.lastActivityKey - a.lastActivityKey || b.atRiskTax - a.atRiskTax)
    else v.sort((a, b) => b.atRiskTax - a.atRiskTax || b.totalTax - a.totalTax)
    return v
  }, [view.vendors, seg, q, sort])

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
          <p className="text-[11px] text-gray-400 mt-1">
            recoverable{view.totals.blockedTax > 0 ? ` · +${inr(view.totals.blockedTax)} blocked, can’t claim` : ""}
          </p>
        </div>
      </div>

      {/* Controls: segment filter + search + sort */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex items-center gap-1">
          {SEGMENTS.map((s) => (
            <button
              key={s.key}
              onClick={() => setSeg(s.key)}
              className={`text-xs font-medium px-2.5 py-1 rounded-lg border transition-colors ${
                seg === s.key ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"
              }`}
            >
              {s.label}
              {counts[s.key] ? <span className={`ml-1 ${seg === s.key ? "text-white/60" : "text-gray-400"}`}>{counts[s.key]}</span> : null}
            </button>
          ))}
        </div>
        <div className="relative ml-auto">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search vendor / GSTIN"
            className="w-48 text-xs pl-8 pr-2 py-1.5 rounded-lg border border-gray-200 focus:outline-none focus:border-gray-400"
          />
        </div>
        <div className="flex items-center gap-1">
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
      </div>

      {/* List */}
      <div className="rounded-2xl bg-white border border-gray-100 overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
        {vendors.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-gray-500">
            {view.vendors.length === 0 ? "No vendor activity in the last 12 months yet." : "No vendors match this filter."}
          </div>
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
                  <div className="text-right flex-shrink-0 w-24">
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
                  <div className="flex-shrink-0 w-44 flex justify-end">
                    {v.status === "at_risk" && <NudgeButton v={v} />}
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
