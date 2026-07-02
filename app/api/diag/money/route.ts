export const runtime = "nodejs"

// TEMPORARY numeric probe — guarded by CRON_SECRET. Confirms the money-model
// cluster (H5/M1/H3) on live data: eligible 2A fallback, pending-3B bucket A,
// and breakdown reconciliation. DELETE after verification.

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { getEligibleClaimable } from "@/lib/itc/eligible"
import { getCreditHistory } from "@/lib/gst/credit-history"
import { getUnclaimedItc } from "@/lib/gst/unclaimed"

export async function POST(req: NextRequest) {
  if ((req.headers.get("authorization") ?? "") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const supabase = createServerClient()
  const { data } = await supabase.from("gst_credentials").select("user_id").eq("status", "active").limit(1).maybeSingle()
  const userId = data?.user_id as string | undefined
  if (!userId) return NextResponse.json({ error: "no active-GST user" }, { status: 404 })

  const [elig, hist, unclaimed] = await Promise.all([
    getEligibleClaimable(userId),
    getCreditHistory(userId),
    getUnclaimedItc(userId),
  ])

  const grossAvailable = Math.round(elig.locked.available + elig.current.net)
  const reconciles = Math.round(grossAvailable - elig.reductions.blockedInPortal) === Math.round(elig.eligible)

  return NextResponse.json({
    eligible: {
      total: Math.round(elig.eligible),
      from2b: Math.round(elig.locked.from2b),
      from2aFallback: Math.round(elig.locked.from2aFallback), // H5: >0 when a completed month's 2B hasn't generated
      currentNet: Math.round(elig.current.net),
      blockedInPortal: Math.round(elig.reductions.blockedInPortal),
    },
    breakdownReconciles: reconciles, // H3: grossAvailable − blockedInPortal === eligible
    grossAvailable,
    creditHistory: {
      pendingMonths: hist.months.filter((m) => m.status === "pending").map((m) => ({ period: m.period, claimable: Math.round(m.claimable), atRisk: Math.round(m.atRisk) })),
      totalAtRisk: Math.round(hist.totals.atRisk),
    },
    unclaimed: {
      totalClaimable: Math.round(unclaimed.totalClaimable),
      buckets: unclaimed.buckets.map((b) => ({ label: b.label, amount: Math.round(b.amount) })),
    },
  })
}
