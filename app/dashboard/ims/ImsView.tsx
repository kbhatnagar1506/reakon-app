"use client"

import { useState, useMemo, useEffect } from "react"
import { useRouter } from "next/navigation"
import {
  RefreshCw, Check, X, Clock, AlertTriangle, Inbox, Loader2, CheckCircle2, Send,
} from "lucide-react"
import type { ImsInbox, ImsInboxItem, ImsPortalStatus } from "@/lib/gst/ims"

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

const CARD_SHADOW = "0 1px 3px rgba(0,0,0,0.06), 0 4px 16px -4px rgba(0,0,0,0.10)"

function money(n: number): string {
  return "₹" + Math.round(n).toLocaleString("en-IN")
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** MMYYYY → "Mar '26". This is the supplier's FILING period — what 2B membership follows. */
function fmtPeriod(p?: string | null): string | null {
  if (!p || !/^\d{6}$/.test(p)) return null
  const m = Number(p.slice(0, 2))
  return `${MONTHS[m - 1] ?? "?"} '${p.slice(4)}`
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
    setDeadline(nd ? new Date(nd).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "")
  }, [inbox.counts.nextDeadline])

  const sections = useMemo(() => {
    const set = new Set(inbox.items.map((i) => i.section))
    return Array.from(set)
  }, [inbox.items])

  const items = useMemo(() => {
    return inbox.items.filter((it) => {
      if (sectionFilter !== "all" && it.section !== sectionFilter) return false
      if (statusFilter === "all") return true
      if (statusFilter === "needs_action") return it.portalStatus === "no_action"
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
      router.refresh()
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Sync failed." })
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
        setBanner(data.pushed > 0
          ? { kind: "success", text: `Pushed ${data.pushed} choice${data.pushed === 1 ? "" : "s"} to the GST portal.` }
          : { kind: "info", text: "Your choices are already reflected on the portal." })
      } else if (data.state === "timeout") {
        setBanner({ kind: "info", text: "Submitted — the portal is still confirming. Re-sync in a moment to verify." })
      } else if (data.state === "error") {
        setBanner({ kind: "error", text: `The portal rejected ${data.failed} choice${data.failed === 1 ? "" : "s"}.` })
      } else {
        setBanner({ kind: "info", text: "Nothing queued to push." })
      }
      router.refresh()
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Push failed." })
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
      setStaged({})
      setConfirmOpen(false)
      router.refresh()
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Save failed." })
      setConfirmOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  const c = inbox.counts
  const lastSynced = inbox.syncedAt
    ? new Date(inbox.syncedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : null

  return (
    <div className="pb-28">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Invoice Management (IMS)</h1>
          <p className="text-sm text-gray-500 mt-1">
            Accept, reject or hold supplier invoices before they flow into your GSTR-2B. Your choices are pushed
            to the GST portal automatically each day — or on demand — with no portal login needed.
          </p>
        </div>
        <button
          onClick={handleSync}
          disabled={syncing}
          className="flex-shrink-0 inline-flex items-center gap-2 text-sm font-medium px-4 h-10 rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
          style={{ boxShadow: CARD_SHADOW }}
        >
          {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          {syncing ? "Syncing…" : "Sync inbox"}
        </button>
      </div>

      {/* Banner */}
      {banner && (
        <div
          className={`mb-4 flex items-start gap-2.5 px-4 py-3 rounded-xl text-sm border ${
            banner.kind === "success" ? "bg-emerald-50 border-emerald-200 text-emerald-800"
            : banner.kind === "error" ? "bg-red-50 border-red-200 text-red-800"
            : "bg-blue-50 border-blue-200 text-blue-800"
          }`}
        >
          {banner.kind === "success" ? <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" />
            : banner.kind === "error" ? <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            : <Clock className="w-4 h-4 mt-0.5 flex-shrink-0" />}
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="ml-auto text-current/60 hover:text-current"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Deemed-acceptance deadline — only invoices whose own cut-off is still ahead */}
      {c.noAction > 0 && (
        <div className="mb-5 flex items-start gap-3 px-4 py-3.5 rounded-xl bg-amber-50 border border-amber-200">
          <AlertTriangle className="w-5 h-5 text-amber-500 mt-0.5 flex-shrink-0" />
          <div className="text-sm text-amber-900">
            <span className="font-semibold">{c.noAction} invoice{c.noAction === 1 ? "" : "s"} awaiting your action.</span>{" "}
            They&apos;ll be <span className="font-semibold">deemed accepted</span>
            {deadline ? <> on <span className="font-semibold">{deadline}</span></> : <> at the next 2B cut-off</>} unless you act —
            <span className="font-semibold tabular-nums"> {money(c.taxAtRisk)}</span> of ITC.
          </div>
        </div>
      )}

      {/* Past cut-off — pending 2B generation (e.g. a GSTR-3B backlog) */}
      {(c.pastCutoffCount ?? 0) > 0 && (
        <div className="mb-5 flex items-start gap-3 px-4 py-3.5 rounded-xl bg-orange-50 border border-orange-200">
          <AlertTriangle className="w-5 h-5 text-orange-500 mt-0.5 flex-shrink-0" />
          <div className="text-sm text-orange-900">
            <span className="font-semibold">{c.pastCutoffCount} invoice{c.pastCutoffCount === 1 ? "" : "s"} are past their 2B cut-off</span> but
            haven&apos;t entered a 2B yet — usually a pending GSTR-3B is pausing 2B generation.
            <span className="font-semibold tabular-nums"> {money(c.pastCutoffTax ?? 0)}</span> of ITC is waiting on that. Clear the 3B backlog to pull it in.
          </div>
        </div>
      )}

      {/* Already settled — each of these invoices is actually present in its period's
          generated 2B, so it was deemed-accepted into it (nothing to do) */}
      {(c.settledCount ?? 0) > 0 && (
        <p className="mb-5 -mt-1 text-xs text-gray-400 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
          {c.settledCount} more invoice{c.settledCount === 1 ? "" : "s"} ({money(c.settledTax ?? 0)}) already in a generated 2B — deemed-accepted, nothing to do.
        </p>
      )}

      {/* Queued choices — push on demand instead of waiting for the daily cron */}
      {c.queued > 0 && (
        <div className="mb-5 flex items-center gap-3 px-4 py-3.5 rounded-xl bg-blue-50 border border-blue-200">
          <Clock className="w-5 h-5 text-blue-500 flex-shrink-0" />
          <div className="text-sm text-blue-900 flex-1">
            <span className="font-semibold tabular-nums">{c.queued}</span> choice{c.queued === 1 ? "" : "s"} queued —
            pushed to the portal at the next daily sync, or send them now.
          </div>
          <button
            onClick={handlePush}
            disabled={pushing}
            className="flex-shrink-0 inline-flex items-center gap-2 text-sm font-semibold px-4 h-9 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {pushing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {pushing ? "Pushing…" : "Push to portal now"}
          </button>
        </div>
      )}

      {/* Stat strip */}
      <div className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-500">
        <span className="font-semibold text-gray-900 tabular-nums">{c.total}</span> in inbox
        <span className="text-gray-300">·</span>
        <span className="tabular-nums text-emerald-600 font-medium">{c.accepted}</span> accepted
        <span className="text-gray-300">·</span>
        <span className="tabular-nums text-amber-600 font-medium">{c.pending}</span> pending
        <span className="text-gray-300">·</span>
        <span className="tabular-nums text-red-600 font-medium">{c.rejected}</span> rejected
        <span className="text-gray-300">·</span>
        <span className="tabular-nums text-gray-700 font-medium">{c.noAction}</span> awaiting you
        {(c.pastCutoffCount ?? 0) > 0 && (
          <>
            <span className="text-gray-300">·</span>
            <span className="tabular-nums text-orange-600 font-medium">{c.pastCutoffCount}</span> stuck (no 2B)
          </>
        )}
        {(c.settledCount ?? 0) > 0 && (
          <>
            <span className="text-gray-300">·</span>
            <span className="tabular-nums text-emerald-600 font-medium">{c.settledCount}</span> already in 2B
          </>
        )}
        {c.queued > 0 && (
          <>
            <span className="text-gray-300">·</span>
            <span className="tabular-nums text-blue-600 font-medium">{c.queued}</span> queued to push
          </>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="inline-flex rounded-xl border border-gray-200 bg-white overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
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
        {sections.length > 1 && (
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className="h-9 px-3 text-sm rounded-xl border border-gray-200 bg-white text-gray-700 focus:outline-none focus:border-gray-400"
            style={{ boxShadow: CARD_SHADOW }}
          >
            <option value="all">All sections</option>
            {sections.map((s) => <option key={s} value={s}>{SECTION_LABEL[s] ?? s}</option>)}
          </select>
        )}
      </div>

      {/* List */}
      {inbox.items.length === 0 ? (
        <EmptyState onSync={handleSync} syncing={syncing} demo={demo} />
      ) : items.length === 0 ? (
        <div className="text-center py-16 text-sm text-gray-400">No invoices match this filter.</div>
      ) : (
        <div className="rounded-2xl bg-white overflow-hidden" style={{ boxShadow: CARD_SHADOW }}>
          {items.map((it, idx) => (
            <Row
              key={it.id}
              it={it}
              staged={staged[it.id]}
              onStage={stage}
              isLast={idx === items.length - 1}
            />
          ))}
        </div>
      )}

      {/* Sticky submit bar */}
      {stagedCount > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-20 flex justify-center px-4 pb-4 pointer-events-none">
          <div
            className="pointer-events-auto flex items-center gap-4 bg-gray-900 text-white rounded-2xl pl-5 pr-3 py-3"
            style={{ boxShadow: "0 10px 40px -8px rgba(0,0,0,0.45)" }}
          >
            <span className="text-sm">
              <span className="font-semibold tabular-nums">{stagedCount}</span> change{stagedCount === 1 ? "" : "s"} ready to save
            </span>
            <button onClick={() => setStaged({})} className="text-sm text-white/60 hover:text-white px-2">Discard</button>
            <button
              onClick={() => setConfirmOpen(true)}
              className="text-sm font-semibold bg-white text-gray-900 px-4 py-2 rounded-xl hover:bg-gray-100 transition-colors"
            >
              Review &amp; save →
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
  it, staged, onStage, isLast,
}: {
  it: ImsInboxItem
  staged: ActionCode | undefined
  onStage: (it: ImsInboxItem, code: ActionCode) => void
  isLast: boolean
}) {
  const effective: ActionCode | null = staged ?? it.desiredAction ?? STATUS_TO_CODE[it.portalStatus]
  const meta = STATUS_META[it.portalStatus]
  const changed = staged !== undefined
  const queued = !changed && (it.pushState === "pending" || it.pushState === "pushing") && it.desiredAction != null
  const pushFailed = !changed && it.pushState === "failed"

  return (
    <div className={`flex items-center gap-4 px-5 py-3.5 ${isLast ? "" : "border-b border-gray-50"} ${
      changed ? "bg-amber-50/40" : queued ? "bg-blue-50/30" : "hover:bg-gray-50/60"
    } transition-colors`}>
      {/* Supplier + doc */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold text-gray-900 truncate">{it.supplierName ?? it.supplierGstin ?? "Unknown supplier"}</p>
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
        <p className="text-sm font-semibold text-gray-900 tabular-nums">{money(it.tax)}</p>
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
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border bg-orange-50 text-orange-700 border-orange-200" title={`Past its cut-off but not yet in your ${fmtPeriod(it.sourceRtnprd) ?? "filed-period"} 2B — that 2B hasn't generated (or hasn't pulled this doc) yet`}>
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
      <div className="flex-shrink-0 inline-flex rounded-lg border border-gray-200 overflow-hidden">
        {ACTIONS.map(({ code, label, icon: Icon, on, off }) => {
          const active = effective === code
          return (
            <button
              key={code}
              title={label}
              onClick={() => onStage(it, code)}
              className={`inline-flex items-center justify-center w-9 h-8 border-l first:border-l-0 border-gray-200 transition-colors ${active ? on : `bg-white ${off}`}`}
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
    <div className="rounded-2xl bg-white py-16 px-6 text-center" style={{ boxShadow: CARD_SHADOW }}>
      <div className="w-12 h-12 rounded-2xl bg-gray-100 flex items-center justify-center mx-auto mb-4">
        <Inbox className="w-6 h-6 text-gray-400" />
      </div>
      <p className="text-sm font-semibold text-gray-900">Your IMS inbox is empty</p>
      <p className="text-sm text-gray-500 mt-1 max-w-sm mx-auto">
        {demo
          ? "In the live product, this pulls every supplier invoice waiting for your action."
          : "Sync to pull the supplier invoices currently waiting for your Accept / Reject / Pending."}
      </p>
      {!demo && (
        <button
          onClick={onSync}
          disabled={syncing}
          className="mt-4 inline-flex items-center gap-2 text-sm font-medium px-4 h-10 rounded-xl bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-50 transition-colors"
        >
          {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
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
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-black/40" onClick={onCancel}>
      <div
        className="w-full max-w-lg bg-white rounded-2xl overflow-hidden flex flex-col max-h-[85vh]"
        style={{ boxShadow: "0 24px 60px -12px rgba(0,0,0,0.5)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 pt-5 pb-4 border-b border-gray-100">
          <h2 className="text-lg font-bold text-gray-900">Save these choices?</h2>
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
