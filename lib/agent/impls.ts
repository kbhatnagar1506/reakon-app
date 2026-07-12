// Tool implementations for the WhatsApp GST superagent.
//
// Each impl wraps a VETTED lib/gst/* or lib/itc/* read (never raw Supabase) and
// TRIMS the result (top-N rows, drop heavy jsonb, round rupees) so a chatty tool
// doesn't blow the 6-turn context. Errors are returned as { error } — never thrown,
// so one bad read can't crash the loop.
//
// Action impls STAGE / ARM only — they never commit to the GST portal or message a
// third party. Commit happens on the next user turn via handlePendingReply's
// agent_confirm branch (lib/followups/replies.ts).

import { getOverviewVerdict } from "@/lib/gst/overview-verdict"
import { getEligibleClaimable } from "@/lib/itc/eligible"
import { monthlySnapshot } from "@/lib/itc/stats"
import { getItcOverview } from "@/lib/gst/overview"
import { getCreditData, getPeriod2bInvoices } from "@/lib/gst/invoices"
import { getGstReturns } from "@/lib/gst/returns"
import { getLive2a } from "@/lib/gst/sync2a"
import { getReconciliation, reconcileForUser, getReconHistory, getBillTimeline } from "@/lib/gst/reconcile"
import { createServerClient } from "@/lib/supabase/server"
import { getVendors } from "@/lib/gst/vendors"
import { getImsInbox, stageImsActions, actionableImsItems, type ImsInboxItem } from "@/lib/gst/ims"
import { getUnclaimedItc } from "@/lib/gst/unclaimed"
import { getDeadlines } from "@/lib/gst/deadlines"
import { getUserDocuments } from "@/lib/documents"
import { getConnectionView } from "@/lib/gst/auth"
import { setPendingAction, AGENT_CONFIRM_TTL_MS } from "@/lib/followups/state"
import type { ImsActionCode } from "@/lib/gst/types"

type ToolResult = { output: Record<string, unknown> } | { error: string }
type Impl = (args: Record<string, unknown>, userId: string) => Promise<ToolResult>

const r0 = (n: number | null | undefined) => Math.round(Number(n) || 0)

const MONTHS3 = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
/** Resolve a loose month string ("feb", "February 2026", "022026") to an MMYYYY
 *  period that actually has data. No year → the most recent matching month. */
function resolveMonth(input: string, available: { value: string; label: string }[]): string | null {
  const s = input.trim().toLowerCase()
  if (/^\d{6}$/.test(s)) return available.find((p) => p.value === s)?.value ?? s
  const m = /([a-z]{3,})\s*'?\s*(\d{2,4})?/.exec(s)
  if (!m) return null
  const mi = MONTHS3.indexOf(m[1].slice(0, 3))
  if (mi < 0) return null
  const mm = String(mi + 1).padStart(2, "0")
  if (m[2]) {
    const yr = m[2].length === 2 ? `20${m[2]}` : m[2]
    const cand = `${mm}${yr}`
    return available.find((p) => p.value === cand)?.value ?? null
  }
  // No year: newest available period for that month.
  const matches = available
    .filter((p) => p.value.slice(0, 2) === mm)
    .sort((a, b) => Number(b.value.slice(2) + b.value.slice(0, 2)) - Number(a.value.slice(2) + a.value.slice(0, 2)))
  return matches[0]?.value ?? null
}

/** Numbering base shared with the WhatsApp digest and stage_ims_decision —
 *  the ONE canonical actionable set (lib/gst/ims.ts). */
const awaitingImsItems = (items: ImsInboxItem[]) => actionableImsItems(items)

export const toolImpls: Record<string, Impl> = {
  // ---- Reads ----------------------------------------------------------------

  async get_overview(_args, userId) {
    const v = await getOverviewVerdict(userId)
    return {
      output: {
        eligibleItc: r0(v.eligible),
        confirmedSlice: r0(v.confirmedSlice),
        watching: v.watching ?? null,
        needsYouCount: v.needsYouCount,
        needsYou: (v.needsYou ?? []).slice(0, 4).map((c) => ({ title: c.title, detail: c.body })),
        recoverableNow: r0(v.recoverableNow),
        // When true, say "≈" / "about" when quoting recoverableNow — the claimed side
        // of filed months is the full 3B Table-4 net, so the gap is an estimate.
        recoverableIsEstimate: v.recoverableIsEstimate,
        atRiskOutside: r0(v.atRiskOutside),
        topVendor: v.topVendorName ?? null,
        nearestDeadline: v.nearestDeadline ?? null,
        billsCaptured: v.billsCaptured,
        allClear: v.allClear,
        backlog: v.backlog ?? null,
      },
    }
  },

  async get_claimable_itc(_args, userId) {
    const e = await getEligibleClaimable(userId)
    return {
      output: {
        eligibleNow: r0(e.eligible),
        lockedAvailable: r0(e.locked?.available),
        currentMonth: { period: e.current?.period ?? null, net: r0(e.current?.net), imsRejected: r0(e.current?.imsRejected) },
        blockedInPortal: r0(e.reductions?.blockedInPortal),
        blockedCount: e.reductions?.blockedCount ?? 0,
        unbookedInWindow: r0(e.flagged?.unbookedInWindow),
      },
    }
  },

  async get_month_snapshot(_args, userId) {
    const s = await monthlySnapshot(userId)
    return {
      output: {
        // BOOKS-SIDE figures from bills the user forwarded this month — NOT the
        // portal 2B. Keyed as forwardedBills so the model never quotes this as
        // "your claimable ITC" (that's get_claimable_itc).
        forwardedBills: {
          bills: s.bills,
          claimable: { total: r0(s.claimable.total), count: s.claimable.count },
          blocked: { total: r0(s.blocked.total), count: s.blocked.count },
          flaggedGstinIssues: s.flagged,
        },
        note: "books-side (from forwarded bills), not the portal 2B figure",
      },
    }
  },

  async get_itc_by_month(_args, userId) {
    const o = await getItcOverview(userId)
    return {
      output: {
        latestPeriod: o.latestPeriod ?? null,
        totals: { itcAvailable: r0(o.totals?.itcAvailable), docs: o.totals?.docs ?? 0 },
        months: (o.periods ?? []).slice(0, 12).map((p) => ({
          period: p.label, itcAvailable: r0(p.itcAvailable), suppliers: p.supplierCount, docs: p.totalDocs,
        })),
        // These are LOCKED GSTR-2B figures — they will NOT sum to get_claimable_itc's
        // "claimable now", which also adds the current open month's live 2A and
        // subtracts 17(5)-blocked credit. If the user notices the gap, explain that.
        note: "locked 2B per month; differs from 'claimable now' (adds current-month 2A, minus blocked).",
      },
    }
  },

  async get_month_detail(args, userId) {
    const monthArg = typeof args.month === "string" ? args.month.trim() : ""
    if (!monthArg) return { error: "month is required (e.g. 'Feb 2026' or 'feb')." }
    const credit = await getCreditData(userId)
    const period = resolveMonth(monthArg, credit.periods)
    if (!period) {
      return { output: { found: false, availableMonths: credit.periods.map((p) => p.label), note: "Couldn't resolve that month — offer the available ones above." } }
    }
    const label = credit.periods.find((p) => p.value === period)?.label ?? period
    const invoices = await getPeriod2bInvoices(userId, period)

    // Aggregate the period's 2B invoices per supplier (the breakdown behind the
    // month's ITC total — the piece get_itc_by_month only counts, never names).
    const bySupplier = new Map<string, { name: string; gstin: string; itc: number; unavailable: number; invoices: number }>()
    for (const inv of invoices) {
      const key = inv.supplierGstin || inv.supplierName
      const s = bySupplier.get(key) ?? { name: inv.supplierName, gstin: inv.supplierGstin, itc: 0, unavailable: 0, invoices: 0 }
      s.invoices += 1
      if (inv.itcAvailable) s.itc += inv.totalTax
      else s.unavailable += inv.totalTax
      bySupplier.set(key, s)
    }
    const suppliers = [...bySupplier.values()].sort((a, b) => b.itc - a.itc)
    const shown = suppliers.slice(0, 15)
    return {
      output: {
        period: label,
        totalItcAvailable: r0(suppliers.reduce((s, x) => s + x.itc, 0)),
        supplierCount: suppliers.length,
        suppliers: shown.map((s) => ({ name: s.name, gstin: s.gstin, itc: r0(s.itc), invoices: s.invoices, ...(s.unavailable > 0 ? { itcUnavailable: r0(s.unavailable) } : {}) })),
        overflow: suppliers.length > shown.length ? suppliers.length - shown.length : 0,
      },
    }
  },

  async get_gst_returns(_args, userId) {
    const g = await getGstReturns(userId)
    return {
      output: {
        latest: g.latest ?? null,
        totals: {
          salesTaxable: r0(g.totals?.salesTaxable),
          outputTax: r0(g.totals?.outputTax),
          itcAvailable: r0(g.totals?.itcAvailable),
          itcClaimed: r0(g.totals?.itcClaimed),
          // Filed-3B gap only — a SUBSET of "recoverable now" (get_unclaimed_itc);
          // keyed to say so, so the model never quotes it as the recoverable total.
          filedGapRecoverable: r0(g.totals?.filedGapRecoverable),
        },
        filingsComplete: g.filingsComplete,
        filingsTracked: g.filingsTracked,
        mismatches: (g.mismatches ?? []).slice(0, 6),
        lastSynced: g.lastSynced ?? null,
      },
    }
  },

  async get_live_2a(_args, userId) {
    const a = await getLive2a(userId)
    if (a.empty) return { output: { empty: true, period: a.label ?? null } }
    return {
      output: {
        period: a.label,
        lastRefreshed: a.lastRefreshed ?? null,
        totals: { suppliers: a.totals?.suppliers ?? 0, docs: a.totals?.docs ?? 0, tax: r0(a.totals?.tax) },
        topSuppliers: (a.suppliers ?? []).slice(0, 8).map((s) => ({ name: s.name, tax: r0(s.tax), invoices: s.invoiceCount })),
      },
    }
  },

  async get_reconciliation(args, userId) {
    let refreshError: string | null = null
    if (args.refresh === true) {
      try { await reconcileForUser(userId) }
      catch (e) { refreshError = e instanceof Error ? e.message : String(e); console.error("[agent] reconcile refresh failed:", e) }
    }
    const rc = await getReconciliation(userId)
    return {
      output: {
        // Tell the model when a requested refresh didn't run, so it won't present
        // stale figures as freshly reconciled.
        ...(args.refresh === true ? { refreshed: refreshError == null, refreshError } : {}),
        lastRun: rc.lastRun ?? null,
        summary: {
          totalBills: rc.summary.totalBills, matched: rc.summary.matched, atRisk: rc.summary.atRisk,
          atRiskTax: r0(rc.summary.atRiskTax), review: rc.summary.review, unbooked: rc.summary.unbooked,
          reconciledPct: rc.summary.reconciledPct,
        },
        atRisk: (rc.atRisk ?? []).slice(0, 8).map((f) => ({ vendor: f.bill?.name ?? null, invoiceNo: f.bill?.invoiceNo ?? null, tax: r0(f.taxAmount) })),
        // The auto-reconciled bills, so "which invoices ARE reconciled" is answerable
        // (previously only a count was available).
        matched: (rc.matched ?? []).slice(0, 10).map((f) => ({ vendor: f.bill?.name ?? f.matched?.name ?? null, invoiceNo: f.bill?.invoiceNo ?? f.matched?.invoiceNo ?? null, tax: r0(f.taxAmount), how: f.tier })),
      },
    }
  },

  async get_vendors(args, userId) {
    const view = await getVendors(userId)
    const hint = typeof args.vendor_hint === "string" ? args.vendor_hint.trim().toLowerCase() : ""
    let vendors = view.vendors
    if (hint) vendors = vendors.filter((v) => v.name.toLowerCase().includes(hint) || (v.gstin ?? "").toLowerCase().includes(hint))
    return {
      output: {
        totals: {
          vendors: view.totals.vendors, atRiskVendors: view.totals.atRiskVendors,
          atRiskTax: r0(view.totals.atRiskTax), blockedTax: r0(view.totals.blockedTax),
        },
        vendors: vendors.slice(0, hint ? 3 : 8).map((v) => ({
          name: v.name, gstin: v.gstin, status: v.status,
          atRiskTax: r0(v.atRiskTax), atRiskInvoices: v.atRiskCount, blockedTax: r0(v.blockedTax),
          reprInvoiceNo: v.reprInvoiceNo, hasPhone: !!v.contact?.phone,
          nudgeCount: v.contact?.nudgeCount ?? 0, lastReplyIntent: v.contact?.replyIntent ?? null,
        })),
      },
    }
  },

  async get_ims_inbox(_args, userId) {
    const inbox = await getImsInbox(userId)
    const awaiting = awaitingImsItems(inbox.items)
    // Derive the ₹ from the SAME actionable set the list shows (counts.taxAtRisk
    // is scoped differently), so count, list, and tax always agree.
    const taxAtStake = r0(awaiting.reduce((s, it) => s + it.tax, 0))
    const shown = awaiting.slice(0, 20)
    return {
      output: {
        awaitingCount: awaiting.length,
        taxAtStake,
        nextDeadline: inbox.counts.nextDeadline ?? null,
        counts: { accepted: inbox.counts.accepted, rejected: inbox.counts.rejected, pending: inbox.counts.pending },
        overflow: awaiting.length > shown.length ? awaiting.length - shown.length : 0,
        awaiting: shown.map((it, i) => ({
          n: i + 1, supplier: it.supplierName ?? "Unknown", invoiceNo: it.docNumber, tax: r0(it.tax),
        })),
      },
    }
  },

  async get_unclaimed_itc(_args, userId) {
    const u = await getUnclaimedItc(userId)
    return {
      output: {
        totalClaimable: r0(u.totalClaimable),
        // When true, quote totalClaimable as "≈ / about" (filed-month gap is an estimate).
        isEstimate: u.approx,
        buckets: (u.buckets ?? []).map((b) => ({ label: b.label, amount: r0(b.amount) })),
        atRisk: u.atRisk ? r0(u.atRisk.amount) : null,
        lost: r0(u.lost),
      },
    }
  },

  async get_deadlines(_args, userId) {
    // The unified engine — same source as the dashboard Deadlines page, so the
    // WhatsApp answer and the UI can never disagree. Covers GSTR-1/3B filings,
    // IMS 14th, Section 16(4), and 180-day reversals, classified by date.
    const view = await getDeadlines(userId)
    return {
      output: {
        overdueCount: view.counts.overdue,
        dueThisWeekCount: view.counts.dueSoon,
        totalAtStake: view.totalAtStake,
        next: view.next
          ? { title: view.next.title, dueDate: view.next.dueDate, daysLeft: view.next.daysLeft, amount: view.next.amount }
          : null,
        // Up to 8 soonest deadlines so the model can answer "what's coming up".
        upcoming: view.items.slice(0, 8).map((i) => ({
          kind: i.kind, title: i.title, dueDate: i.dueDate, daysLeft: i.daysLeft, urgency: i.urgency, amount: i.amount,
        })),
      },
    }
  },

  async get_documents(args, userId) {
    const hint = typeof args.hint === "string" ? args.hint.trim().toLowerCase() : ""
    const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 10)
    let docs = await getUserDocuments(userId)
    if (hint) {
      docs = docs.filter((d) => {
        const ex = d.extraction
        return (ex?.vendor_name ?? "").toLowerCase().includes(hint) || (ex?.invoice_number ?? "").toLowerCase().includes(hint)
      })
    }
    return {
      output: {
        count: docs.length,
        bills: docs.slice(0, limit).map((d) => ({
          vendor: d.extraction?.vendor_name ?? null,
          invoiceNo: d.extraction?.invoice_number ?? null,
          date: d.extraction?.invoice_date ?? null,
          total: r0(d.extraction?.total_amount),
          itc: r0(d.extraction?.itc_amount),
          verdict: d.extraction?.itc_scenario ?? null,
          blocked: !!d.extraction?.itc_blocked,
          blockedCategory: d.extraction?.blocked_category ?? null,
        })),
      },
    }
  },

  async get_gst_connection(_args, userId) {
    const c = await getConnectionView(userId)
    return {
      output: { status: c.status, connected: c.status === "active", gstin: c.gstin ?? null, legalName: c.legalName ?? null, live: c.live ?? null, expiresAt: c.tokenExpiresAt ?? null },
    }
  },

  async get_recon_history(args, userId) {
    const hint = typeof args.bill_hint === "string" ? args.bill_hint.trim().toLowerCase() : ""
    if (hint) {
      // Resolve the bill, then its state timeline across runs.
      const supabase = createServerClient()
      const { data: bills } = await supabase
        .from("document_extractions")
        .select("id, vendor_name, invoice_number, documents!inner(deleted_at)")
        .eq("user_id", userId).is("deleted_at", null).eq("status", "done")
        .is("documents.deleted_at", null)
        .or(`vendor_name.ilike.%${hint}%,invoice_number.ilike.%${hint}%`)
        .limit(3)
      if (!bills?.length) return { output: { found: false, note: "No bill matched that vendor/invoice hint." } }
      if (bills.length > 1) {
        return { output: { found: true, ambiguous: true, candidates: bills.map((b) => ({ vendor: b.vendor_name, invoiceNo: b.invoice_number })), note: "Multiple bills match — ask which one." } }
      }
      const timeline = await getBillTimeline(userId, bills[0].id as string)
      return {
        output: {
          vendor: bills[0].vendor_name ?? null,
          invoiceNo: bills[0].invoice_number ?? null,
          // Each hop = when the bill ENTERED that state, with the engine's reasoning.
          timeline: timeline.map((h) => ({ at: h.at, state: h.state, trigger: h.trigger, why: h.reasoning })),
        },
      }
    }
    const runs = await getReconHistory(userId, 8)
    return {
      output: {
        runs: runs.map((r) => ({
          at: r.startedAt, trigger: r.trigger, bills: r.billsIn,
          changes: r.deltas,      // per-state delta vs previous run; null = first run
          counts: r.counts,
        })),
        note: "changes = what moved vs the run before (e.g. missing_in_2b:+1 = one bill newly at-risk).",
      },
    }
  },

  async get_notification_log(_args, userId) {
    const supabase = createServerClient()
    const [{ data: sent }, { data: pending }] = await Promise.all([
      supabase
        .from("notification_events")
        .select("kind, payload, sent_at, batch_id")
        .eq("user_id", userId).eq("status", "sent")
        .order("sent_at", { ascending: false }).limit(20),
      supabase
        .from("notification_events")
        .select("kind, payload, created_at, priority")
        .eq("user_id", userId).eq("status", "pending")
        .order("created_at", { ascending: false }).limit(10),
    ])
    // Group sent events by batch → one entry per actual WhatsApp brief.
    const byBatch = new Map<string, { at: string; events: Array<Record<string, unknown>> }>()
    const reactive: Array<Record<string, unknown>> = []
    for (const e of sent ?? []) {
      const item = { kind: e.kind, ...(e.payload as Record<string, unknown>) }
      if (e.batch_id) {
        const b = byBatch.get(e.batch_id as string) ?? { at: e.sent_at as string, events: [] }
        b.events.push(item)
        byBatch.set(e.batch_id as string, b)
      } else {
        reactive.push({ at: e.sent_at, ...item })
      }
    }
    return {
      output: {
        briefs: [...byBatch.values()].slice(0, 6),                       // bundled proactive sends
        reactiveAlerts: reactive.slice(0, 6),                            // e.g. vendor replied
        queued: (pending ?? []).map((p) => ({ kind: p.kind, priority: p.priority, ...(p.payload as Record<string, unknown>) })).slice(0, 6),
      },
    }
  },

  async get_upload_status(_args, userId) {
    const supabase = createServerClient()
    const { data: docs } = await supabase
      .from("documents")
      .select("id, original_filename, mime_type, created_at, extraction:document_extractions(status, needs_review, itc_scenario, model, raw_ocr)")
      .eq("user_id", userId).eq("source", "upload").is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12)
    const items = (docs ?? [])
      // Row-docs of a bulk import are internal detail — report files, not rows.
      .filter((d) => !String(d.original_filename ?? "").includes("· row "))
      .map((d) => {
        const ex = Array.isArray(d.extraction) ? d.extraction[0] : d.extraction
        const bulk = (ex?.raw_ocr as Record<string, any> | null)?.bulk_report
        return bulk
          ? { file: d.original_filename, type: "bulk_import", status: bulk.status, rows: bulk.totalRows, imported: bulk.imported, needsReview: bulk.needsReview, duplicates: bulk.duplicates, failed: bulk.failed?.length ?? 0 }
          : { file: d.original_filename, type: "document", status: ex?.status ?? "pending", verdict: ex?.itc_scenario ?? null, needsReview: ex?.needs_review ?? false }
      })
    return { output: { uploads: items, note: items.length ? undefined : "No dashboard uploads yet — bills can be uploaded at app.reakon.in/dashboard/documents." } }
  },

  // ---- Actions (stage / arm only — never commit) ---------------------------

  async stage_ims_decision(args, userId) {
    const action = String(args.action ?? "").toUpperCase() as ImsActionCode
    if (!["A", "R", "P"].includes(action)) return { error: "action must be A, R, or P" }

    const inbox = await getImsInbox(userId)
    const awaiting = awaitingImsItems(inbox.items)
    if (!awaiting.length) return { output: { staged: 0, note: "No invoices are awaiting a decision right now." } }

    const nums = Array.isArray(args.invoice_numbers)
      ? new Set(args.invoice_numbers.map((n) => Number(n)).filter((n) => Number.isFinite(n)))
      : null
    const selected = nums && nums.size ? awaiting.filter((_it, i) => nums.has(i + 1)) : awaiting
    if (!selected.length) return { error: "None of those invoice numbers matched the awaiting list. Re-check get_ims_inbox." }

    try {
      await stageImsActions(userId, selected.map((it) => ({ invoiceId: it.id, action })))
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Failed to stage." }
    }

    // Arm the push confirmation — the user's next YES commits it via handlePendingReply.
    await setPendingAction(userId, {
      action_type: "agent_confirm",
      document_id: null,
      payload: { kind: "push_ims" },
      ttlMs: AGENT_CONFIRM_TTL_MS,
    })

    const label = action === "A" ? "accept" : action === "R" ? "reject" : "pending"
    return {
      output: {
        staged: selected.length,
        action: label,
        totalTax: r0(selected.reduce((s, it) => s + it.tax, 0)),
        invoices: selected.slice(0, 5).map((it) => ({ supplier: it.supplierName ?? "Unknown", invoiceNo: it.docNumber, tax: r0(it.tax) })),
        note: "Staged locally. Tell the user exactly what was staged and that they should reply YES to send it to the GST portal now (otherwise it goes at the next daily sync).",
      },
    }
  },

  async prepare_ims_push(_args, userId) {
    const inbox = await getImsInbox(userId)
    const queued = inbox.items.filter((it) => it.desiredAction != null)
    if (!queued.length) return { output: { armed: false, note: "Nothing is staged to push. Stage a decision first." } }
    await setPendingAction(userId, {
      action_type: "agent_confirm",
      document_id: null,
      payload: { kind: "push_ims" },
      ttlMs: AGENT_CONFIRM_TTL_MS,
    })
    return {
      output: {
        armed: true,
        queued: queued.length,
        note: "Confirmation armed. Tell the user to reply YES to send their staged decisions to the GST portal.",
      },
    }
  },

  async prepare_vendor_nudge(args, userId) {
    const hint = String(args.vendor_hint ?? "").trim().toLowerCase()
    if (!hint) return { error: "vendor_hint is required." }
    const view = await getVendors(userId)
    const matches = view.vendors.filter((v) => v.name.toLowerCase().includes(hint) || (v.gstin ?? "").toLowerCase().includes(hint))
    if (!matches.length) return { output: { found: false, note: "No vendor matched that name in the at-risk list." } }
    if (matches.length > 1) {
      return { output: { found: true, ambiguous: true, candidates: matches.slice(0, 5).map((v) => v.name), note: "Multiple vendors match — ask the user which one." } }
    }
    const v = matches[0]
    if (v.status !== "at_risk" || !v.reprInvoiceNo) {
      return { output: { found: true, nudgeable: false, note: `${v.name} isn't in the at-risk state (status: ${v.status}) — no reminder needed.` } }
    }
    if (!v.contact?.phone) {
      return { output: { found: true, nudgeable: false, needsPhone: true, vendor: v.name, note: `No WhatsApp number on file for ${v.name}. Tell the user to add it on the Vendors page first.` } }
    }

    await setPendingAction(userId, {
      action_type: "agent_confirm",
      document_id: null,
      payload: {
        kind: "nudge_vendor",
        vendorGstin: v.gstin,
        vendorName: v.name,
        invoiceNo: v.reprInvoiceNo,
        invoiceDate: v.reprInvoiceDate,
      },
      ttlMs: AGENT_CONFIRM_TTL_MS,
    })
    return {
      output: {
        armed: true,
        vendor: v.name,
        invoiceNo: v.reprInvoiceNo,
        atRiskTax: r0(v.atRiskTax),
        note: `Confirmation armed. Echo the vendor (${v.name}) + invoice and tell the user to reply YES to send the filing reminder.`,
      },
    }
  },
}
