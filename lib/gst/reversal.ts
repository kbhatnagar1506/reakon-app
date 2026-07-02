// 180-day ITC reversal watch (Section 16(2), 2nd proviso, CGST Act).
//
// If you claim ITC on a purchase but don't pay the supplier (invoice value + tax)
// within 180 days of the invoice date, that ITC must be reversed — added back to
// your output liability with interest. Once you pay, you can re-claim it.
//
// Reakon can't see bank payments, so the user marks a bill "paid" here. This
// module surfaces claimable, unpaid bills whose 180-day clock is running out.
//
// NOTE: depends on a `paid_at timestamptz null` column on document_extractions.
// Every query is defensive — if the column isn't there yet, the watch degrades
// to empty instead of throwing (so the dashboard never breaks pre-migration).

import { createServerClient } from "@/lib/supabase/server"

export const REVERSAL_DAYS = 180
// Start warning this many days before the 180-day deadline.
export const WARN_WINDOW_DAYS = 30

export interface ReversalItem {
  docId: string
  vendor: string
  invoiceNo: string | null
  invoiceDate: string          // ISO date
  itcAmount: number            // ITC at risk of reversal
  deadline: string             // ISO date (invoice_date + 180d)
  daysLeft: number             // negative = already past the deadline
}

export interface ReversalWatch {
  dueSoon: ReversalItem[]      // 0 < daysLeft <= WARN_WINDOW
  overdue: ReversalItem[]      // daysLeft <= 0 — reversal already due
  totalAtRisk: number          // sum of itc across both buckets
  hasColumn: boolean           // false when the paid_at migration hasn't run yet
}

const EMPTY: ReversalWatch = { dueSoon: [], overdue: [], totalAtRisk: 0, hasColumn: false }

function daysBetween(fromISO: string, to: Date): number {
  const from = new Date(fromISO)
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000)
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * Claimable, unpaid purchases within WARN_WINDOW of (or past) their 180-day
 * reversal deadline. Only `claimable_pending_connector` bills count — blocked /
 * RCM / duplicate / composition carry no reversible ITC.
 */
export async function get180DayWatch(userId: string): Promise<ReversalWatch> {
  const supabase = createServerClient()

  // Only bills old enough to be inside the warning window can qualify.
  const oldestRelevant = addDays(new Date().toISOString().slice(0, 10), -(REVERSAL_DAYS - WARN_WINDOW_DAYS))

  const cols =
    "document_id, vendor_name, invoice_number, invoice_date, itc_amount, paid_at, " +
    "documents!inner(deleted_at)"

  const { data, error } = await supabase
    .from("document_extractions")
    .select(cols)
    .eq("user_id", userId)
    .eq("itc_scenario", "claimable_pending_connector")
    .eq("status", "done")
    .is("paid_at", null)
    .is("documents.deleted_at", null)
    .not("invoice_date", "is", null)
    .lte("invoice_date", oldestRelevant)
    .order("invoice_date", { ascending: true })

  if (error) {
    // Most likely the paid_at column isn't there yet. Degrade to empty.
    console.warn(`[reversal] get180DayWatch degraded (paid_at column missing?): ${error.message}`)
    return EMPTY
  }
  const rows = (data ?? []) as unknown as Record<string, unknown>[]

  const now = new Date()
  const dueSoon: ReversalItem[] = []
  const overdue: ReversalItem[] = []

  for (const r of rows) {
    const invoiceDate = r.invoice_date as string
    const itc = Number(r.itc_amount) || 0
    if (itc <= 0) continue
    const elapsed = daysBetween(invoiceDate, now)
    const daysLeft = REVERSAL_DAYS - elapsed
    const item: ReversalItem = {
      docId: r.document_id as string,
      vendor: (r.vendor_name as string) ?? "Unknown vendor",
      invoiceNo: (r.invoice_number as string) ?? null,
      invoiceDate,
      itcAmount: itc,
      deadline: addDays(invoiceDate, REVERSAL_DAYS),
      daysLeft,
    }
    // daysLeft === 0 is the 180th day ITSELF — payment made today still satisfies
    // the 2nd proviso to s.16(2), so it's "due today", not overdue.
    if (daysLeft < 0) overdue.push(item)
    else if (daysLeft <= WARN_WINDOW_DAYS) dueSoon.push(item)
  }

  // Overdue first (most urgent), then soonest deadline.
  overdue.sort((a, b) => a.daysLeft - b.daysLeft)
  dueSoon.sort((a, b) => a.daysLeft - b.daysLeft)

  const totalAtRisk = [...overdue, ...dueSoon].reduce((s, i) => s + i.itcAmount, 0)
  return { dueSoon, overdue, totalAtRisk, hasColumn: true }
}

/** Mark / unmark a bill as paid to the supplier. paidAt null clears it. */
export async function markBillPaid(
  userId: string,
  documentId: string,
  paidAt: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createServerClient()
  const { error } = await supabase
    .from("document_extractions")
    .update({ paid_at: paidAt })
    .eq("user_id", userId)
    .eq("document_id", documentId)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}
