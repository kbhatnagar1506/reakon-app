"use client"

import { useState, useMemo, useEffect } from "react"
import { useRouter } from "next/navigation"
import {
  RefreshCw, Check, X, Clock, AlertTriangle, Inbox, Loader2, CheckCircle2, Send, ShieldCheck, ArrowRight,
} from "lucide-react"
import type { ImsInbox, ImsInboxItem, ImsPortalStatus } from "@/lib/gst/ims"
import { inr } from "@/lib/format"
import {
  CARD_SHADOW as KIT_CARD_SHADOW, Reveal, StatTile, SectionHead,
} from "@/app/dashboard/_components/ui"
import { useToast } from "@/app/dashboard/_components/Toast"

type ActionCode = "A" | "R" | "P"
type StatusFilter = "all" | "needs_action" | "accepted" | "rejected" | "pending"

const SECTION_LABEL: Record<string, string> = {
  b2b: "B2B", b2ba: "B2B amend",
  b2bcn: "Credit note", b2bcna: "CN amend",
  b2bdn: "Debit note", b2bdna: "DN amend",
  ecom: "E-commerce", ecoma: "ECO amend",
}

const STATUS_META: Record<ImsPortalStatus, { label: string; dot: string; chip: string }> = {
  accepted:  { label: "Accepted", dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected:  { label: "Rejected", dot: "bg-red-500",     chip: "bg-red-50 text-red-700 border-red-200" },
  pending:   { label: "Pending",  dot: "bg-amber-500",   chip: "bg-amber-50 text-amber-700 border-amber-200" },
  no_action: { label: "No action",dot: "bg-gray-300",    chip: "bg-gray-50 text-gray-500 border-gray-200" },
}

const ACTIONS: { code: ActionCode; label: string; icon: typeof Check; on: string; off: string }[] = [
  { code: "A", label: "Accept",  icon: Check, on: "bg-emerald-600 text-white border-emerald-600", off: "text-emerald-700 border-gray-200 hover:bg-emerald-50 hover:border-emerald-200" },
  { code: "R", label: "Reject",  icon: X,     on: "bg-red-600 text-white border-red-600",         off: "text-red-700 border-gray-200 hover:bg-red-50 hover:border-red-200" },
  { code: "P", label: "Pending", icon: Clock, on: "bg-amber-500 text-white border-amber-500",     off: "text-amber-700 border-gray-200 hover:bg-amber-50 hover:border-amber-200" },
]

const STATUS_TO_CODE: Record<ImsPortalStatus, ActionCode | null> = {
  accepted: "A", rejected: "R", pending: "P", no_action: null,
}
const CODE_TO_STATUS: Record<ActionCode, ImsPortalStatus> = {
  A: "accepted", R: "rejected", P: "pending",
}

const CARD_SHADOW = KIT_CARD_SHADOW

function money(n: number): string {
  return inr(Math.round(n))
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** MMYYYY → "Mar 2026" — matches the app-wide periodLabel format so periods read the
 *  same everywhere. This is the supplier's FILING period; the surrounding copy ("Filed
 *  {period}", "Supplier filed in {period}") already conveys that, so it needs no
 *  distinct short-year style. */
function fmtPeriod(p?: string | null): string | null {
  if (!p || !/^\d{6}$/.test(p)) return null
  const m = Number(p.slice(0, 2))
  return `${MONTHS[m - 1] ?? "?"} ${p.slice(2)}`
}

/** True when the supplier filed this invoice in a return period OTHER than its invoice-date month
 *  (a late filing) — the case where the "In 2B"/"Past cut-off" label looks surprising. */
function isLateFiled(docDate?: string | null, rtnprd?: string | null): boolean {
  if (!docDate || !rtnprd || !/^\d{6}$/.test(rtnprd)) return false
  const parts = docDate.split("-")           // doc_date is DD-MM-YYYY
  if (parts.length !== 3) return false
  return `${parts[1].padStart(2, "0")}${parts[2]}` !== rtnprd
}

export default function ImsView({ inbox, demo = false }: { inbox: ImsInbox; demo?: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const [staged, setStaged] = useState<Record<string, ActionCode>>({})
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [sectionFilter, setSectionFilter] = useState<string>("all")
  const [syncing, setSyncing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [banner, setBanner] = useState<{ kind: "success" | "error" | "info"; text: string } | null>(null)
  const [deadline, setDeadline] = useState<string>("")

  // Nearest real per-invoice cut-off (computed server-side from each invoice's own
  // period); format client-side to avoid locale hydration drift.
  useEffect(() => {
    const nd = inbox.counts.nextDeadline
    setDeadline(nd ? new Date(nd).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }) : "")
  }, [inbox.counts.nextDeadline])

  const sections = useMemo(() => {
    const set = new Set(inbox.items.map((i) => i.section))
    return Array.from(set)
  }, [inbox.items])

  const items = useMemo(() => {
    return inbox.items.filter((it) => {
      if (sectionFilter !== "all" && it.section !== sectionFilter) return false
      if (statusFilter === "all") return true
      // "Awaiting" must match the tile's counts.noAction (the genuinely-upcoming set),
      // NOT every no_action row — settled-into-2B and past-cutoff rows are no_action too
      // but aren't awaiting your action (see counts loop in lib/gst/ims.ts).
      if (statusFilter === "needs_action") return it.portalStatus === "no_action" && !it.settledIn2b && !it.pastCutoff
      return it.portalStatus === statusFilter
    })
  }, [inbox.items, statusFilter, sectionFilter])

  const stagedList = useMemo(() => {
    return Object.entries(staged)
      .map(([id, action]) => {
        const it = inbox.items.find((x) => x.id === id)
        return it ? { it, action } : null
      })
      .filter(Boolean) as { it: ImsInboxItem; action: ActionCode }[]
  }, [staged, inbox.items])

  const stagedCount = stagedList.length

  function stage(it: ImsInboxItem, code: ActionCode) {
    setStaged((prev) => {
      const next = { ...prev }
      // Baseline = the row's effective choice today (a queued change, else portal status).
      const baseline = it.desiredAction ?? STATUS_TO_CODE[it.portalStatus]
      if (code === baseline) delete next[it.id]   // clicking the current choice = no change
      else next[it.id] = code
      return next
    })
  }

  async function handleSync() {
    if (demo) { setBanner({ kind: "info", text: "This is a live demo — IMS sync is disabled." }); return }
    setSyncing(true)
    setBanner(null)
    try {
      const res = await fetch("/api/gst/ims/sync", { method: "POST" })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Sync failed.")
      setBanner({ kind: "success", text: `Synced ${data.persisted ?? 0} invoices from your IMS inbox.` })
      toast.success("IMS inbox synced", `${data.persisted ?? 0} invoices pulled from the portal.`)
      router.refresh()
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Sync failed."
      setBanner({ kind: "error", text: msg })
      toast.error("Sync failed", msg)
    } finally {
      setSyncing(false)
    }
  }

  async function handlePush() {
    if (demo) { setBanner({ kind: "info", text: "This is a live demo — pushing to the portal is disabled." }); return }
    setPushing(true)
    setBanner(null)
    try {
      const res = await fetch("/api/gst/ims/push", { method: "POST" })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Push failed.")
      if (data.state === "done") {
        if (data.pushed > 0) {
          setBanner({ kind: "success", text: `Pushed ${data.pushed} choice${data.pushed === 1 ? "" : "s"} to the GST portal.` })
          toast.success("Pushed to GST portal", `${data.pushed} choice${data.pushed === 1 ? "" : "s"} confirmed on the portal.`)
        } else {
          setBanner({ kind: "info", text: "Your choices are already reflected on the portal." })
          toast.info("Already up to date", "Your choices are already on the portal.")
        }
      } else if (data.state === "timeout") {
        setBanner({ kind: "info", text: "Submitted — the portal is still confirming. Re-sync in a moment to verify." })
        toast.info("Portal still confirming", "Re-sync in a moment to verify.")
      } else if (data.state === "error") {
        setBanner({ kind: "error", text: `The portal rejected ${data.failed} choice${data.failed === 1 ? "" : "s"}.` })
        toast.error("Portal rejected some choices", `${data.failed} choice${data.failed === 1 ? "" : "s"} failed.`)
      } else {
        setBanner({ kind: "info", text: "Nothing queued to push." })
        toast.info("Nothing to push", "No queued choices.")
      }
      router.refresh()
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Push failed."
      setBanner({ kind: "error", text: msg })
      toast.error("Push failed", msg)
    } finally {
      setPushing(false)
    }
  }

  async function handleSubmit() {
    if (demo) {
      setConfirmOpen(false)
      setStaged({})
      setBanner({ kind: "info", text: "This is a live demo — your Accept/Reject/Pending choices weren't saved or sent to the portal." })
      return
    }
    setSubmitting(true)
    setBanner(null)
    try {
      const actions = stagedList.map(({ it, action }) => ({ invoiceId: it.id, action }))
      const res = await fetch("/api/gst/ims/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actions }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Couldn't save your choices.")
      const n = data.staged ?? 0
      setBanner({
        kind: "success",
        text: `Saved ${n} choice${n === 1 ? "" : "s"}. Reakon pushes these to the portal at the next daily sync — or hit “Push to portal now”.`,
      })
      toast.success(`Saved ${n} choice${n === 1 ? "" : "s"}`, "Pushed at the next daily sync, or push now.")
      setStaged({})
      setConfirmOpen(false)
      router.refresh()
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Save failed."
      setBanner({ kind: "error", text: msg })
      toast.error("Save failed", msg)
      setConfirmOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  const c = inbox.counts
  const lastSynced = inbox.syncedAt
    ? new Date(inbox.syncedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : null

  // The hero figure: ITC at risk when something's awaiting, else credit in the inbox.
  const heroAtRisk = c.noAction > 0
  const heroTone = heroAtRisk
    ? { border: "border-amber-100", from: "from-amber-50", via: "via-amber-50/50", glow: "bg-amber-300/20", tile: "bg-amber-100", ring: "ring-amber-200/60", icon: "text-amber-600", live: "bg-amber-400", dot: "bg-amber-500" }
    : { border: "border-emerald-100", from: "from-emerald-50", via: "via-emerald-50/50", glow: "bg-emerald-300/20", tile: "bg-emerald-100", ring: "ring-emerald-200/60", icon: "text-emerald-600", live: "bg-emerald-400", dot: "bg-emerald-500" }

  return (
    <div className="pb-28">
      {/* Header */}
      <Reveal>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Invoice Management (IMS)</h1>
            <p className="mt-1 max-w-2xl text-sm text-gray-500">
              Accept, reject or hold supplier invoices before they flow into your GSTR-2B. Your choices are pushed
              to the GST portal automatically each day — or on demand — with no portal login needed.
            </p>
          </div>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="group w-full sm:w-auto flex-shrink-0 inline-flex items-center justify-center sm:justify-start gap-2 text-sm font-medium px-4 h-10 rounded-lg border border-gray-200 bg-white text-gray-700 transition-all duration-200 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-50"
            style={{ boxShadow: CARD_SHADOW }}
          >
            {syncing
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : <RefreshCw className="w-4 h-4 transition-transform duration-300 group-hover:rotate-90" />}
            {syncing ? "Syncing…" : "Sync inbox"}
          </button>
        </div>
      </Reveal>

      {/* Banner */}
      {banner && (
        <div
          className={`mt-4 flex items-start gap-2.5 px-4 py-3 rounded-2xl text-sm border ${
            banner.kind === "success" ? "bg-emerald-50 border-emerald-200 text-emerald-800"
            : banner.kind === "error" ? "bg-red-50 border-red-200 text-red-800"
            : "bg-blue-50 border-blue-200 text-blue-800"
          }`}
          style={{ boxShadow: CARD_SHADOW }}
        >
          {banner.kind === "success" ? <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" />
            : banner.kind === "error" ? <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            : <Clock className="w-4 h-4 mt-0.5 flex-shrink-0" />}
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="ml-auto text-current/60 hover:text-current"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* HERO — the one headline surface. Amber when something's awaiting you,
          calm emerald when the inbox is quiet. Carries the deemed-acceptance copy. */}
      <Reveal delay={90} className="mt-5">
        <div
          className={`relative overflow-hidden rounded-3xl border bg-gradient-to-br to-white px-5 py-5 sm:px-7 sm:py-6 ${heroTone.border} ${heroTone.from} ${heroTone.via}`}
          style={{ boxShadow: CARD_SHADOW }}
        >
          <span className={`pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full blur-3xl ${heroTone.glow}`} aria-hidden="true" />
          <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
          <div className="relative flex items-start gap-4">
            <span className={`relative mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl ring-1 ${heroTone.tile} ${heroTone.ring}`}>
              {heroAtRisk && <span className={`pulse-ring absolute inset-0 rounded-2xl ${heroTone.live}/30`} aria-hidden="true" />}
              {heroAtRisk
                ? <Clock className={`relative h-6 w-6 ${heroTone.icon}`} />
                : <ShieldCheck className={`relative h-6 w-6 ${heroTone.icon}`} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className={`text-sm font-semibold uppercase tracking-wide ${heroAtRisk ? "text-amber-700" : "text-emerald-700"}`}>
                  {heroAtRisk ? "Awaiting your action" : "Your IMS inbox is clear"}
                </h2>
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className={`pulse-ring absolute inline-flex h-full w-full rounded-full ${heroTone.live}`} />
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${heroTone.dot}`} />
                </span>
              </div>
              {heroAtRisk ? (
                <>
                  <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-4xl">
                    {money(c.taxAtRisk)}
                    <span className="ml-1.5 text-base font-normal text-gray-500">of ITC at risk</span>
                  </p>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                    <span className="font-semibold text-gray-900">{c.noAction} invoice{c.noAction === 1 ? "" : "s"}</span> will be{" "}
                    <span className="font-semibold text-amber-700">deemed accepted</span>
                    {deadline ? <> on <span className="font-semibold text-amber-700">{deadline}</span></> : <> at the next 2B cut-off</>} unless you act.
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-4xl">
                    {c.total}
                    <span className="ml-1.5 text-base font-normal text-gray-500">invoice{c.total === 1 ? "" : "s"} in inbox</span>
                  </p>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                    Nothing needs you right now — every supplier invoice is actioned or already settled into a 2B.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </Reveal>

      {/* Past cut-off — pending 2B generation (e.g. a GSTR-3B backlog) */}
      {(c.pastCutoffCount ?? 0) > 0 && (
        <Reveal delay={150} className="mt-4">
          <div
            className="flex items-start gap-3 px-5 py-4 rounded-2xl bg-amber-50 border border-amber-200"
            style={{ boxShadow: CARD_SHADOW }}
          >
            <AlertTriangle className="w-5 h-5 text-amber-500 mt-0.5 flex-shrink-0" />
            <div className="text-sm text-amber-900">
              <span className="font-semibold">{c.pastCutoffCount} invoice{c.pastCutoffCount === 1 ? "" : "s"} are past their 2B cut-off</span> but
              haven&apos;t entered a 2B yet — usually a pending GSTR-3B is pausing 2B generation.
              <span className="font-semibold tabular-nums"> {money(c.pastCutoffTax ?? 0)}</span> of ITC is waiting on that. Clear the 3B backlog to pull it in.
            </div>
          </div>
        </Reveal>
      )}

      {/* Queued choices — push on demand instead of waiting for the daily cron */}
      {c.queued > 0 && (
        <Reveal delay={180} className="mt-4">
          <div
            className="flex flex-col items-start gap-3 px-5 py-4 rounded-2xl bg-blue-50 border border-blue-200 sm:flex-row sm:items-center"
            style={{ boxShadow: CARD_SHADOW }}
          >
            <Clock className="w-5 h-5 text-blue-500 flex-shrink-0 hidden sm:block" />
            <div className="text-sm text-blue-900 flex-1">
              <span className="font-semibold tabular-nums">{c.queued}</span> choice{c.queued === 1 ? "" : "s"} queued —
              pushed to the portal at the next daily sync, or send them now.
            </div>
            <button
              onClick={handlePush}
              disabled={pushing}
              className="group w-full sm:w-auto flex-shrink-0 inline-flex items-center justify-center sm:justify-start gap-2 text-sm font-semibold px-4 h-9 rounded-lg bg-blue-600 text-white transition-all duration-200 hover:bg-blue-700 disabled:opacity-50"
            >
              {pushing
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : <Send className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />}
              {pushing ? "Pushing…" : "Push to portal now"}
            </button>
          </div>
        </Reveal>
      )}

      {/* Stat tiles — the counts at a glance, color rationed to meaning */}
      <Reveal delay={210} className="mt-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <StatTile label="In inbox" value={c.total} icon={Inbox} tone="gray" />
          <StatTile label="Awaiting you" value={c.noAction} icon={Clock} tone={c.noAction > 0 ? "amber" : "gray"} sub={c.noAction > 0 ? `${money(c.taxAtRisk)} of ITC` : "all actioned"} />
          <StatTile label="Accepted" value={c.accepted} icon={Check} tone={c.accepted > 0 ? "emerald" : "gray"} />
          <StatTile label="Pending" value={c.pending} icon={Clock} tone={c.pending > 0 ? "amber" : "gray"} />
          <StatTile label="Rejected" value={c.rejected} icon={X} tone={c.rejected > 0 ? "red" : "gray"} />
          {(c.pastCutoffCount ?? 0) > 0 && (
            <StatTile label="Stuck · no 2B" value={c.pastCutoffCount ?? 0} icon={AlertTriangle} tone="amber" sub={money(c.pastCutoffTax ?? 0)} />
          )}
          {(c.settledCount ?? 0) > 0 && (
            <StatTile label="Already in 2B" value={c.settledCount ?? 0} icon={CheckCircle2} tone="emerald" sub={`${money(c.settledTax ?? 0)} · settled`} />
          )}
          {c.queued > 0 && (
            <StatTile label="Queued to push" value={c.queued} icon={Send} tone="blue" />
          )}
        </div>
      </Reveal>

      {/* Already settled — each of these invoices is actually present in its period's
          generated 2B, so it was deemed-accepted into it (nothing to do) */}
      {(c.settledCount ?? 0) > 0 && (
        <p className="mt-4 text-xs text-gray-400 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
          {c.settledCount} invoice{c.settledCount === 1 ? "" : "s"} ({money(c.settledTax ?? 0)}) already in a generated 2B — deemed-accepted, nothing to do.
        </p>
      )}

      {/* List */}
      <Reveal delay={240} className="mt-6">
        <SectionHead
          title="Inbox"
          count={items.length}
          subtitle="Each row is one supplier invoice — accept, reject or hold it for your 2B."
          action={
            sections.length > 1 ? (
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                className="h-9 px-3 text-sm rounded-lg border border-gray-200 bg-white text-gray-700 transition-colors focus:outline-none focus:border-gray-400"
                style={{ boxShadow: CARD_SHADOW }}
              >
                <option value="all">All sections</option>
                {sections.map((s) => <option key={s} value={s}>{SECTION_LABEL[s] ?? s}</option>)}
              </select>
            ) : undefined
          }
        />

        {/* Status filter segmented control */}
        <div className="mb-4 flex flex-wrap rounded-lg border border-gray-200 bg-white overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
          {([
            ["all", "All"], ["needs_action", "Awaiting"], ["accepted", "Accepted"], ["pending", "Pending"], ["rejected", "Rejected"],
          ] as [StatusFilter, string][]).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`px-3.5 h-9 text-sm font-medium border-l first:border-l-0 border-gray-100 transition-colors ${
                statusFilter === key ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {inbox.items.length === 0 ? (
          <EmptyState onSync={handleSync} syncing={syncing} demo={demo} />
        ) : items.length === 0 ? (
          <div className="rounded-2xl bg-white border border-gray-100 text-center py-16 text-sm text-gray-400" style={{ boxShadow: CARD_SHADOW }}>
            No invoices match this filter.
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-gray-100 overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
            {items.map((it, idx) => (
              <Row
                key={it.id}
                it={it}
                staged={staged[it.id]}
                onStage={stage}
                isLast={idx === items.length - 1}
                index={idx}
              />
            ))}
          </div>
        )}
      </Reveal>

      {/* Sticky submit bar */}
      {stagedCount > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-20 flex justify-center px-4 pb-4 pointer-events-none [padding-bottom:calc(1rem+env(safe-area-inset-bottom))]">
          <div
            className="reveal pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 gap-y-2 sm:gap-x-4 bg-gray-900 text-white rounded-2xl px-3 py-3 sm:pl-5 sm:pr-3 max-w-[calc(100vw-2rem)]"
            style={{ boxShadow: "0 10px 40px -8px rgba(0,0,0,0.45)" }}
          >
            <span className="flex items-center gap-2 text-sm">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-amber-400" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
              </span>
              <span><span className="font-semibold tabular-nums">{stagedCount}</span> change{stagedCount === 1 ? "" : "s"} ready to save</span>
            </span>
            <button onClick={() => setStaged({})} className="text-sm text-white/60 hover:text-white px-2 transition-colors">Discard</button>
            <button
              onClick={() => setConfirmOpen(true)}
              className="group inline-flex items-center gap-1.5 text-sm font-semibold bg-white text-gray-900 px-4 py-2 rounded-xl transition-colors hover:bg-gray-100"
            >
              Review &amp; save
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      )}

      {/* Confirm modal — the second step before the live portal write */}
      {confirmOpen && (
        <ConfirmModal
          changes={stagedList}
          demo={demo}
          submitting={submitting}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={handleSubmit}
        />
      )}
    </div>
  )
}

function Row({
  it, staged, onStage, isLast, index,
}: {
  it: ImsInboxItem
  staged: ActionCode | undefined
  onStage: (it: ImsInboxItem, code: ActionCode) => void
  isLast: boolean
  index: number
}) {
  const effective: ActionCode | null = staged ?? it.desiredAction ?? STATUS_TO_CODE[it.portalStatus]
  const meta = STATUS_META[it.portalStatus]
  const changed = staged !== undefined
  const queued = !changed && (it.pushState === "pending" || it.pushState === "pushing") && it.desiredAction != null
  const pushFailed = !changed && it.pushState === "failed"
  // Settled (already in a generated 2B) recedes — muted text, no hover emphasis.
  const settled = !changed && !queued && it.portalStatus === "no_action" && it.settledIn2b === true
  const aiRef = `IMS invoice ${it.docNumber} from ${it.supplierName ?? it.supplierGstin ?? "unknown supplier"}${it.supplierGstin ? ` (${it.supplierGstin})` : ""} — ${SECTION_LABEL[it.section] ?? it.section}, tax ${money(it.tax)}, taxable ${money(it.taxable)}, status ${meta.label}${settled ? " (already in 2B)" : ""}${it.pastCutoff ? ", past cut-off" : ""}`

  return (
    <div
      className={`reveal flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:flex-nowrap sm:px-5 ${isLast ? "" : "border-b border-gray-50"} transition-colors ${
        changed ? "bg-amber-50/50" : queued ? "bg-blue-50/30" : settled ? "bg-gray-50/30 hover:bg-gray-50/60" : "hover:bg-gray-50/70"
      }`}
      style={{ animationDelay: `${Math.min(index, 12) * 60}ms` }}
      data-ai-ref={aiRef}
      title="Click to reference in Reakon AI"
    >
      {/* Supplier + doc */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className={`text-sm font-semibold truncate ${settled ? "text-gray-500" : "text-gray-900"}`}>{it.supplierName ?? it.supplierGstin ?? "Unknown supplier"}</p>
          <span className="flex-shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 uppercase tracking-wide">
            {SECTION_LABEL[it.section] ?? it.section}
          </span>
        </div>
        <p className="text-xs text-gray-400 mt-0.5 font-mono truncate">
          {it.docNumber}{it.docDate ? ` · ${it.docDate}` : ""}{it.supplierGstin ? ` · ${it.supplierGstin}` : ""}
        </p>
        {fmtPeriod(it.sourceRtnprd) && (
          isLateFiled(it.docDate, it.sourceRtnprd) ? (
            <p className="text-[11px] mt-0.5 text-amber-600">
              Supplier filed in {fmtPeriod(it.sourceRtnprd)} — counts toward that month&apos;s 2B, not the invoice date
            </p>
          ) : (
            <p className="text-[11px] mt-0.5 text-gray-400">Filed {fmtPeriod(it.sourceRtnprd)}</p>
          )
        )}
      </div>

      {/* Amounts */}
      <div className="text-right flex-shrink-0 hidden sm:block">
        <p className={`text-sm font-semibold tabular-nums ${settled ? "text-gray-500" : "text-gray-900"}`}>{money(it.tax)}</p>
        <p className="text-[10px] text-gray-400 uppercase tracking-wide">tax · {money(it.taxable)} taxable</p>
      </div>

      {/* Current status */}
      <div className="flex-shrink-0 w-28 hidden md:flex items-center justify-center">
        {changed ? (
          <span className="text-[11px] text-amber-600 font-medium">unsaved</span>
        ) : queued ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border bg-blue-50 text-blue-700 border-blue-200">
            {it.pushState === "pushing" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Clock className="w-3 h-3" />}
            Queued
          </span>
        ) : pushFailed ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border bg-red-50 text-red-700 border-red-200" title={it.pushError ?? undefined}>
            <AlertTriangle className="w-3 h-3" />
            Push failed
          </span>
        ) : it.portalStatus === "no_action" && it.settledIn2b ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200" title={`This invoice is in your ${fmtPeriod(it.sourceRtnprd) ?? "filed-period"} 2B — deemed-accepted into it`}>
            <CheckCircle2 className="w-3 h-3" /> In 2B
          </span>
        ) : it.portalStatus === "no_action" && it.pastCutoff ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border bg-amber-50 text-amber-700 border-amber-200" title={`Past its cut-off but not yet in your ${fmtPeriod(it.sourceRtnprd) ?? "filed-period"} 2B — that 2B hasn't generated (or hasn't pulled this doc) yet`}>
            <Clock className="w-3 h-3" /> Past cut-off
          </span>
        ) : (
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border ${meta.chip}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
          </span>
        )}
      </div>

      {/* Action segment */}
      <div className="flex-shrink-0 inline-flex rounded-lg border border-gray-200 overflow-hidden ml-auto sm:ml-0">
        {ACTIONS.map(({ code, label, icon: Icon, on, off }) => {
          const active = effective === code
          return (
            <button
              key={code}
              title={label}
              aria-label={label}
              onClick={() => onStage(it, code)}
              className={`inline-flex items-center justify-center w-10 h-10 sm:w-9 sm:h-8 border-l first:border-l-0 border-gray-200 transition-colors ${active ? on : `bg-white ${off}`}`}
            >
              <Icon className="w-4 h-4" />
            </button>
          )
        })}
      </div>
    </div>
  )
}

function EmptyState({ onSync, syncing, demo }: { onSync: () => void; syncing: boolean; demo: boolean }) {
  return (
    <div className="rounded-2xl bg-white border border-gray-100 py-16 px-6 text-center" style={{ boxShadow: CARD_SHADOW }}>
      <div className="w-12 h-12 rounded-2xl bg-emerald-100 ring-1 ring-emerald-200/60 flex items-center justify-center mx-auto mb-4">
        <Inbox className="w-6 h-6 text-emerald-600" />
      </div>
      <p className="text-base font-semibold text-gray-900">Your IMS inbox is empty</p>
      <p className="text-sm text-gray-500 mt-1 max-w-sm mx-auto leading-relaxed">
        {demo
          ? "In the live product, this pulls every supplier invoice waiting for your action."
          : "Sync to pull the supplier invoices currently waiting for your Accept / Reject / Pending."}
      </p>
      {!demo && (
        <button
          onClick={onSync}
          disabled={syncing}
          className="group mt-4 inline-flex items-center gap-2 text-sm font-medium px-4 h-10 rounded-lg bg-gray-900 text-white transition-colors hover:bg-gray-800 disabled:opacity-50"
        >
          {syncing
            ? <Loader2 className="w-4 h-4 animate-spin" />
            : <RefreshCw className="w-4 h-4 transition-transform duration-300 group-hover:rotate-90" />}
          {syncing ? "Syncing…" : "Sync IMS inbox"}
        </button>
      )}
    </div>
  )
}

function ConfirmModal({
  changes, demo, submitting, onCancel, onConfirm,
}: {
  changes: { it: ImsInboxItem; action: ActionCode }[]
  demo: boolean
  submitting: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const summary = useMemo(() => {
    let a = 0, r = 0, p = 0
    for (const { action } of changes) { if (action === "A") a++; else if (action === "R") r++; else p++ }
    return { a, r, p }
  }, [changes])

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-0 sm:p-4 bg-black/40" onClick={onCancel}>
      <div
        className="reveal w-full sm:max-w-lg bg-white rounded-none sm:rounded-2xl overflow-hidden flex flex-col h-full sm:h-auto max-h-screen sm:max-h-[85vh]"
        style={{ boxShadow: "0 24px 60px -12px rgba(0,0,0,0.5)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 pt-5 pb-4 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-900">Save these choices?</h2>
          <p className="text-sm text-gray-500 mt-1">
            {demo
              ? "This is a live demo — nothing will be saved or sent."
              : "Reakon saves these now and pushes them to your GSTN IMS at the next daily sync (or instantly via “Push to portal now”). They change which invoices flow into your GSTR-2B — you can re-action them until your 2B drafts."}
          </p>
          <div className="flex items-center gap-3 mt-3 text-sm">
            {summary.a > 0 && <span className="inline-flex items-center gap-1.5 text-emerald-700"><Check className="w-4 h-4" /> {summary.a} accept</span>}
            {summary.r > 0 && <span className="inline-flex items-center gap-1.5 text-red-700"><X className="w-4 h-4" /> {summary.r} reject</span>}
            {summary.p > 0 && <span className="inline-flex items-center gap-1.5 text-amber-700"><Clock className="w-4 h-4" /> {summary.p} pending</span>}
          </div>
        </div>

        <div className="overflow-y-auto px-6 py-3 divide-y divide-gray-50">
          {changes.map(({ it, action }) => (
            <div key={it.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900 truncate">{it.supplierName ?? it.supplierGstin ?? "Unknown"}</p>
                <p className="text-xs text-gray-400 font-mono truncate">{it.docNumber} · {money(it.tax)} tax</p>
              </div>
              <span className={`text-xs font-semibold px-2 py-1 rounded-md ${
                action === "A" ? "bg-emerald-50 text-emerald-700"
                : action === "R" ? "bg-red-50 text-red-700"
                : "bg-amber-50 text-amber-700"
              }`}>
                {CODE_TO_STATUS[action]}
              </span>
            </div>
          ))}
        </div>

        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-end gap-3">
          <button onClick={onCancel} disabled={submitting} className="text-sm font-medium px-4 h-10 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={submitting}
            className="inline-flex items-center gap-2 text-sm font-semibold px-5 h-10 rounded-xl bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-50"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {submitting ? "Saving…" : demo ? "Got it" : `Save ${changes.length} choice${changes.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  )
}
