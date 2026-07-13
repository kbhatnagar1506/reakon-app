"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Users, AlertTriangle, CheckCircle2, FileWarning, Calendar, TrendingDown, Send, Loader2, Check, Ban, Search, ShieldCheck, MessageCircle, Phone, Pencil } from "lucide-react"
import { inr } from "@/lib/format"
import {
  CARD_SHADOW,
  Reveal,
  StatTile,
  GradientPanel,
  CountUp,
} from "@/app/dashboard/_components/ui"
import { useToast } from "@/app/dashboard/_components/Toast"

type VendorStatus = "at_risk" | "blocked" | "unbooked_only" | "ok"
interface VendorContact {
  phone: string | null
  email: string | null
  optedOut: boolean
  lastNudgedAt: string | null
  nudgeCount: number
  lastReply: string | null
  lastReplyAt: string | null
  replyIntent: string | null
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

// Human-readable copy for the nudge API's failure reasons.
const REASON_LABEL: Record<string, string> = {
  no_phone:     "No WhatsApp number on file for this vendor.",
  opted_out:    "This vendor opted out of reminders.",
  rate_limited: "Already reminded in the last 7 days.",
  not_found:    "Couldn't find this vendor's contact record.",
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

// at_risk → amber (red is rationed to the page hero); blocked → amber; ok → emerald; unbooked → gray.
const STATUS: Record<VendorStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  at_risk: { label: "Hasn’t filed · at risk", cls: "bg-amber-50 text-amber-700 border-amber-100", Icon: AlertTriangle },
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

const INTENT_LABEL: Record<string, { label: string; cls: string }> = {
  filed:     { label: "Says: already filed", cls: "text-emerald-700 bg-emerald-50 border-emerald-100" },
  will_file: { label: "Says: will file soon", cls: "text-amber-700 bg-amber-50 border-amber-100" },
  dispute:   { label: "Disputing invoice",   cls: "text-red-600 bg-red-50 border-red-100" },
  other:     { label: "Replied",             cls: "text-gray-600 bg-gray-50 border-gray-200" },
}

function ReplyBadge({ contact }: { contact: VendorContact }) {
  if (!contact.lastReply || !contact.lastReplyAt) return null
  const style = INTENT_LABEL[contact.replyIntent ?? "other"] ?? INTENT_LABEL.other
  const daysAgo = Math.floor((Date.now() - new Date(contact.lastReplyAt).getTime()) / 86_400_000)
  const when = daysAgo === 0 ? "today" : daysAgo === 1 ? "yesterday" : `${daysAgo}d ago`
  return (
    <span
      title={contact.lastReply}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${style.cls}`}
    >
      <MessageCircle className="h-3 w-3 flex-shrink-0" />
      {style.label} · {when}
    </span>
  )
}

function NudgeButton({ v, demo = false }: { v: VendorRow; demo?: boolean }) {
  const router = useRouter()
  const recentlyNudged = v.contact?.lastNudgedAt
    ? Date.now() - new Date(v.contact.lastNudgedAt).getTime() < 7 * 86_400_000
    : false
  const [phase, setPhase] = useState<"idle" | "input" | "sending" | "saving" | "sent">(recentlyNudged ? "sent" : "idle")
  const [phone, setPhone] = useState(v.contact?.phone ?? "")
  const [err, setErr] = useState<string | null>(null)
  const toast = useToast()

  const nudgeCount = v.contact?.nudgeCount ?? 0
  const hasPhone = !!v.contact?.phone

  if (!v.reprInvoiceNo) return null
  if (v.contact?.optedOut) return <span className="text-[11px] text-gray-400">opted out</span>
  // Escalation exhausted: 3 reminders sent, still holding up credit, no useful reply.
  if (nudgeCount >= 3 && v.contact?.replyIntent !== "filed" && phase !== "sent") {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs font-medium text-gray-500"
        title="Reminded 3 times over 3 weeks with no filing — this one likely needs a phone call."
      >
        <Ban className="h-3.5 w-3.5" /> No response ×3
      </span>
    )
  }
  if (phase === "sent") {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700"
        title={nudgeCount > 1 ? `Auto-reminded ${nudgeCount} times so far` : undefined}
      >
        <Check className="h-3.5 w-3.5" /> Reminded{nudgeCount > 1 ? ` ×${nudgeCount}` : ""}
      </span>
    )
  }

  async function send(p?: string) {
    if (demo) {
      toast.success("Live demo", "WhatsApp reminders send for real once you sign in to your own account.")
      return
    }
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
      if (res.ok && body.ok) {
        setPhase("sent")
        toast.success("Reminder sent", `${v.name} was nudged to file on WhatsApp.`)
      } else {
        const reason = REASON_LABEL[body.reason as string] ?? body.error ?? "Failed"
        setErr(reason)
        setPhase(hasPhone ? "idle" : "input")
        toast.error("Couldn't send reminder", reason)
      }
    } catch {
      setErr("Network error")
      setPhase(hasPhone ? "idle" : "input")
      toast.error("Network error", "Couldn't reach the server — try again.")
    }
  }

  // Save/update the contact WITHOUT sending a reminder.
  async function saveContact(p: string) {
    if (demo) {
      toast.success("Live demo", "Saving a vendor's number is enabled once you sign in to your own account.")
      return
    }
    setPhase("saving")
    setErr(null)
    try {
      const res = await fetch("/api/vendors/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorGstin: v.gstin, vendorName: v.name, phone: p }),
      })
      const body = await res.json().catch(() => ({}))
      if (res.ok && body.ok) {
        toast.success(hasPhone ? "Number updated" : "Number saved", v.name)
        setPhase("idle")
        router.refresh()
      } else {
        const msg = body.error ?? "Couldn't save"
        setErr(msg)
        setPhase("input")
        toast.error("Couldn't save number", msg)
      }
    } catch {
      setErr("Network error")
      setPhase("input")
      toast.error("Network error", "Couldn't reach the server — try again.")
    }
  }

  if (phase === "input" || phase === "saving") {
    const valid = phone.replace(/\D/g, "").length >= 8
    const busy = phase === "saving"
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-1.5">
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="WhatsApp no."
            autoFocus
            className="w-28 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs transition-colors focus:border-gray-400 focus:outline-none"
          />
          <button
            disabled={!valid || busy}
            onClick={() => saveContact(phone.trim())}
            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
          </button>
          <button
            disabled={!valid || busy}
            onClick={() => send(phone.trim())}
            className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white transition-opacity hover:bg-emerald-700 disabled:opacity-40"
          >
            Save &amp; nudge
          </button>
        </div>
        {err
          ? <span className="text-[11px] text-red-500">{err}</span>
          : <button onClick={() => { setPhase("idle"); setErr(null) }} className="text-[11px] text-gray-400 hover:text-gray-600">Cancel</button>}
      </div>
    )
  }

  // No number yet — offer to add one (save-only or save-and-nudge).
  if (!hasPhone) {
    return (
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setPhase("input")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-600 transition-all duration-200 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-800"
        >
          <Phone className="h-3.5 w-3.5" /> Add number
        </button>
        {err && <span className="max-w-[110px] text-[11px] text-red-500">{err}</span>}
      </div>
    )
  }

  // Has a number — show Nudge as the primary action, with a quiet edit affordance.
  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => send()}
        disabled={phase === "sending"}
        title={`WhatsApp: ${v.contact?.phone}`}
        className="group/nudge inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3.5 py-2 text-sm font-medium text-emerald-700 transition-all duration-200 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
      >
        {phase === "sending" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5 transition-transform duration-200 group-hover/nudge:translate-x-0.5" />}
        Nudge
      </button>
      <button
        onClick={() => { setPhone(v.contact?.phone ?? ""); setPhase("input") }}
        title="Edit number"
        className="inline-flex items-center justify-center rounded-lg border border-gray-200 bg-white p-2 text-gray-400 transition-colors hover:bg-gray-50 hover:text-gray-600"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      {err && <span className="max-w-[110px] text-[11px] text-red-500">{err}</span>}
    </div>
  )
}

export default function VendorsView({ view, demo = false }: { view: VendorsView; demo?: boolean }) {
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

  const hasRisk = view.totals.atRiskTax > 0

  return (
    <div>
      {/* Page title */}
      <Reveal>
        <div className="mb-5">
          <h1 className="text-2xl font-semibold text-gray-900">Vendors</h1>
          <p className="mt-1 text-sm text-gray-500">
            Every supplier across your bills and GSTR-2B/2A — who&apos;s filed, who hasn&apos;t, and how much credit each
            one is holding up.
          </p>
        </div>
      </Reveal>

      {/* HERO — the one headline figure: how much credit is at risk right now */}
      <Reveal delay={60}>
        <GradientPanel tone={hasRisk ? "red" : "emerald"} icon={hasRisk ? TrendingDown : ShieldCheck} className="mb-6">
          <span
            className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent"
            aria-hidden="true"
          />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className={`text-sm font-semibold uppercase tracking-wide ${hasRisk ? "text-red-700" : "text-emerald-700"}`}>
                  {hasRisk ? "ITC at risk right now" : "No credit at risk"}
                </h2>
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className={`pulse-ring absolute inline-flex h-full w-full rounded-full ${hasRisk ? "bg-red-400" : "bg-emerald-400"}`} />
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${hasRisk ? "bg-red-500" : "bg-emerald-500"}`} />
                </span>
              </div>
              <p className={`mt-1 text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl ${hasRisk ? "text-red-700" : "text-emerald-800"}`}>
                <CountUp value={view.totals.atRiskTax} />
              </p>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                {hasRisk ? (
                  <>
                    Held up by {view.totals.atRiskVendors} vendor{view.totals.atRiskVendors === 1 ? "" : "s"} who haven&apos;t filed
                    their GSTR-1 yet, across {view.totals.atRiskInvoices} invoice{view.totals.atRiskInvoices === 1 ? "" : "s"}.
                    {view.totals.blockedTax > 0 ? ` A further ${inr(view.totals.blockedTax)} is blocked under 17(5) and can’t be claimed.` : ""}
                  </>
                ) : (
                  <>Every supplier on your bills has filed — nothing is holding up your input credit right now.</>
                )}
              </p>
            </div>
          </div>
        </GradientPanel>
      </Reveal>

      {/* Stat tiles */}
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Reveal delay={120}>
          <StatTile label="Vendors" value={view.totals.vendors} icon={Users} />
        </Reveal>
        <Reveal delay={180}>
          <StatTile
            label="At-risk vendors"
            value={view.totals.atRiskVendors}
            sub={`${view.totals.atRiskInvoices} invoice${view.totals.atRiskInvoices === 1 ? "" : "s"}`}
            icon={AlertTriangle}
            tone={view.totals.atRiskVendors > 0 ? "amber" : "gray"}
          />
        </Reveal>
        <Reveal delay={240}>
          <StatTile
            label="ITC at risk"
            value={inr(view.totals.atRiskTax)}
            sub={`recoverable${view.totals.blockedTax > 0 ? ` · +${inr(view.totals.blockedTax)} blocked, can’t claim` : ""}`}
            icon={TrendingDown}
            tone={hasRisk ? "red" : "gray"}
          />
        </Reveal>
      </div>

      {/* Controls: segment filter + search + sort */}
      <Reveal delay={300}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {SEGMENTS.map((s) => (
              <button
                key={s.key}
                onClick={() => setSeg(s.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all duration-200 ${
                  seg === s.key
                    ? "border-gray-900 bg-gray-900 text-white"
                    : "border-gray-200 bg-white text-gray-500 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-700"
                }`}
              >
                {s.label}
                {counts[s.key] ? (
                  <span
                    className={`tabular-nums ${seg === s.key ? "text-white/60" : "text-gray-400"}`}
                  >
                    {counts[s.key]}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
          <div className="relative order-last w-full sm:order-none sm:ml-auto sm:w-48">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search vendor / GSTIN"
              className="w-full rounded-lg border border-gray-200 py-1.5 pl-8 pr-2 text-xs transition-colors focus:border-gray-400 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(["date", "risk"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSort(s)}
                className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all duration-200 ${
                  sort === s
                    ? "border-gray-900 bg-gray-900 text-white"
                    : "border-gray-200 bg-white text-gray-500 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-700"
                }`}
              >
                {s === "date" ? (
                  <>
                    <Calendar className="h-3 w-3" />
                    Latest
                  </>
                ) : (
                  "By risk"
                )}
              </button>
            ))}
          </div>
        </div>
      </Reveal>

      {/* List */}
      <Reveal delay={360}>
        <div
          className="overflow-hidden rounded-2xl border border-gray-100 bg-white"
          style={{ boxShadow: CARD_SHADOW }}
        >
          {vendors.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-gray-500">
              {view.vendors.length === 0 ? "No vendor activity in the last 12 months yet." : "No vendors match this filter."}
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {vendors.map((v, i) => {
                const st = STATUS[v.status]
                const aiRef = `Vendor ${v.name}${v.gstin ? ` (${v.gstin})` : ""} — ${st.label}, ${v.invoiceCount} invoice${v.invoiceCount === 1 ? "" : "s"}${v.atRiskTax > 0 ? `, ${inr(v.atRiskTax)} at risk` : `, ${inr(v.totalTax)} credit`}${v.blockedTax > 0 ? `, ${inr(v.blockedTax)} blocked` : ""}${v.lastActivity ? `, last activity ${fmtDate(v.lastActivity)}` : ""}`
                return (
                  <div
                    key={(v.gstin ?? v.name) + i}
                    className="reveal flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3.5 transition-colors hover:bg-gray-50/60 sm:flex-nowrap"
                    style={{ animationDelay: `${Math.min(i, 12) * 60}ms` }}
                    data-ai-ref={aiRef}
                    title="Click to reference in Reakon AI"
                  >
                    <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                      <p className="truncate text-sm font-medium text-gray-900">{v.name}</p>
                      <p className="truncate font-mono text-xs text-gray-400">
                        {v.gstin ?? "no GSTIN"} · {v.invoiceCount} invoice{v.invoiceCount === 1 ? "" : "s"}
                        {v.lastActivity ? ` · ${fmtDate(v.lastActivity)}` : ""}
                      </p>
                      {v.contact?.lastReply && (
                        <div className="mt-1">
                          <ReplyBadge contact={v.contact} />
                        </div>
                      )}
                    </div>
                    <span
                      className={`inline-flex flex-shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium sm:hidden ${st.cls}`}
                    >
                      <st.Icon className="h-3 w-3" /> {st.label}
                    </span>
                    <span
                      className={`hidden flex-shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium sm:inline-flex ${st.cls}`}
                    >
                      <st.Icon className="h-3 w-3" /> {st.label}
                    </span>
                    <div className="ml-auto flex-shrink-0 text-right sm:ml-0 sm:w-24">
                      {v.atRiskTax > 0 ? (
                        <>
                          <p className="text-sm font-semibold tabular-nums text-amber-700">{inr(v.atRiskTax)}</p>
                          <p className="text-[11px] text-gray-400">at risk</p>
                        </>
                      ) : (
                        <>
                          <p className="text-sm font-medium tabular-nums text-gray-700">{inr(v.totalTax)}</p>
                          <p className="text-[11px] text-gray-400">credit</p>
                        </>
                      )}
                    </div>
                    <div className="flex flex-shrink-0 justify-end sm:w-44">
                      {v.status === "at_risk" && <NudgeButton v={v} demo={demo} />}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </Reveal>

      <Reveal delay={420}>
        <p className="mt-3 text-xs leading-relaxed text-gray-400">
          At-risk = the vendor hasn&apos;t filed their GSTR-1, so the credit isn&apos;t in your 2B yet. The recovery loop
          lets you nudge these vendors directly over WhatsApp.
        </p>
      </Reveal>
    </div>
  )
}
