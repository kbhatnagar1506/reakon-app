// Cross-view number invariants — the "all numbers always perfect" tripwire.
//
// Every business quantity must be derived ONE way no matter which page or agent
// tool renders it. This script loads the same lib readers the app uses and asserts
// the invariants that make the dashboard internally consistent. Run it after any
// change to lib/gst/* or lib/itc/*, and before/after deploys that re-bucket money.
//
//   pnpm verify-numbers <userId|all> [--snapshot [path]]
//
//   --snapshot   also persist per-user figures to a timestamped JSON file
//                (default snapshots/numbers-<YYYY-MM-DD-HHmm>.json) so before/after
//                can be diffed across two deploys instead of eyeballed.
//
// Exit code: 0 all green, 1 any invariant failed (drift table printed).

import { readFileSync, mkdirSync, writeFileSync } from "fs"
import { resolve } from "path"

// ── env bootstrap (before any lib import touches process.env) ────────────────
for (const file of [".env.local", ".env"]) {
  try {
    for (const line of readFileSync(resolve(process.cwd(), file), "utf8").split("\n")) {
      const i = line.indexOf("=")
      if (i <= 0 || line.trimStart().startsWith("#")) continue
      const k = line.slice(0, i).trim()
      const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "")
      if (!(k in process.env)) process.env[k] = v
    }
  } catch { /* file absent — fine */ }
}

async function main() {
  // Dynamic imports AFTER env bootstrap so createServerClient sees the keys.
  const { createServerClient } = await import("@/lib/supabase/server")
  const { getOverviewVerdict } = await import("@/lib/gst/overview-verdict")
  const { getEligibleClaimable } = await import("@/lib/itc/eligible")
  const { getItcOverview } = await import("@/lib/gst/overview")
  const { getReconciliation } = await import("@/lib/gst/reconcile")
  const { getVendors } = await import("@/lib/gst/vendors")
  const { getUnclaimedItc } = await import("@/lib/gst/unclaimed")
  const { getCreditHistory } = await import("@/lib/gst/credit-history")
  const { getCreditData } = await import("@/lib/gst/invoices")
  const { getImsInbox } = await import("@/lib/gst/ims")
  const { getGstReturns } = await import("@/lib/gst/returns")
  const { toolImpls } = await import("@/lib/agent/impls")

  const args = process.argv.slice(2)
  const snapIdx = args.indexOf("--snapshot")
  const snapshot = snapIdx !== -1
  const snapPathArg = snapshot && args[snapIdx + 1] && !args[snapIdx + 1].startsWith("-") ? args[snapIdx + 1] : null
  const target = args.find((a) => !a.startsWith("-") && a !== snapPathArg)

  if (!target) {
    console.error("usage: pnpm verify-numbers <userId|all> [--snapshot [path]]")
    process.exit(2)
  }

  const supabase = createServerClient()
  let userIds: string[]
  if (target === "all") {
    // Every live user with a GST connection — the population whose numbers render.
    const { data } = await supabase
      .from("gst_credentials")
      .select("user_id, users!inner(deleted_at)")
      .is("users.deleted_at", null)
    userIds = [...new Set((data ?? []).map((r) => r.user_id as string))]
  } else {
    userIds = [target]
  }
  if (!userIds.length) {
    console.log("no users to check")
    process.exit(0)
  }

  type Row = { user: string; invariant: string; expected: number; actual: number; delta: number }
  const failures: Row[] = []
  const snapshots: Record<string, Record<string, number | boolean | null>> = {}
  const TOL = 1 // ₹ — r2 rounding noise across derivations

  const close = (a: number, b: number) => Math.abs(a - b) <= TOL
  const r0 = (n: number | null | undefined) => Math.round(Number(n) || 0)

  for (const userId of userIds) {
    const short = userId.slice(0, 8)
    const [overview, eligible, itcOverview, recon, vendors, unclaimed, history, creditData, ims, returns] =
      await Promise.all([
        getOverviewVerdict(userId),
        getEligibleClaimable(userId),
        getItcOverview(userId),
        getReconciliation(userId).catch(() => null),
        getVendors(userId).catch(() => null),
        getUnclaimedItc(userId),
        getCreditHistory(userId),
        getCreditData(userId),
        getImsInbox(userId).catch(() => null),
        getGstReturns(userId),
      ])

    const check = (invariant: string, expected: number, actual: number) => {
      if (!close(expected, actual)) {
        failures.push({ user: short, invariant, expected, actual, delta: Math.round((actual - expected) * 100) / 100 })
      }
    }

    // 1. The breakdown panel reconciles to the headline.
    check("grossAvailable − blockedInPortal = eligible",
      overview.breakdown.grossAvailable - overview.breakdown.blockedInPortal, overview.eligible)

    // 2. ONE at-risk rule: recon summary === vendors rollup (post RCM unification).
    if (recon && vendors) check("recon.atRiskTax = vendors.atRiskTax", vendors.totals.atRiskTax, recon.summary.atRiskTax)

    // 3. Recoverable-now really is A + B.
    if (ims) check("unclaimed.total = history.atRisk + ims.pastCutoffTax",
      history.totals.atRisk + (ims.counts.pastCutoffTax ?? 0), unclaimed.totalClaimable)

    // 4. Unclaimed's C bucket === recon at-risk.
    if (recon && unclaimed.atRisk) check("unclaimed.atRisk = recon.atRiskTax", recon.summary.atRiskTax, unclaimed.atRisk.amount)

    // 5. Per-period 2B flatten ≈ rollup column (a drift here means summarize2b is wrong).
    const historyByPeriod = new Map(history.months.map((m) => [m.period, m.claimable]))
    for (const t of creditData.trend) {
      const roll = historyByPeriod.get(t.period)
      if (roll != null) check(`2B flatten = rollup [${t.period}]`, roll, t.itcAvailable)
    }

    // 6. eligible's locked 2B slice === the overview rollup total.
    check("eligible.locked.from2b = itcOverview.itcAvailable", itcOverview.totals.itcAvailable, eligible.locked.from2b)

    // 7. Agent tool outputs mirror their lib sources (r0 rounding).
    const [aOverview, aVendors, aUnclaimed] = await Promise.all([
      toolImpls.get_overview({}, userId),
      toolImpls.get_vendors({}, userId),
      toolImpls.get_unclaimed_itc({}, userId),
    ])
    if ("output" in aOverview) {
      check("agent.get_overview.eligibleItc = eligible", r0(overview.eligible), Number(aOverview.output.eligibleItc))
      check("agent.get_overview.recoverableNow = unclaimed.total", r0(unclaimed.totalClaimable), Number(aOverview.output.recoverableNow))
    }
    if ("output" in aVendors && vendors) {
      const t = aVendors.output.totals as { atRiskTax: number }
      check("agent.get_vendors.atRiskTax = vendors.atRiskTax", r0(vendors.totals.atRiskTax), Number(t.atRiskTax))
    }
    if ("output" in aUnclaimed) {
      check("agent.get_unclaimed.totalClaimable = unclaimed.total", r0(unclaimed.totalClaimable), Number(aUnclaimed.output.totalClaimable))
    }

    snapshots[userId] = {
      eligible: overview.eligible,
      recoverableNow: unclaimed.totalClaimable,
      recoverableIsEstimate: unclaimed.approx,
      atRisk_vendors: vendors?.totals.atRiskTax ?? null,
      atRisk_recon: recon?.summary.atRiskTax ?? null,
      claimable_12mo: creditData.kpis.totalItc,
      claimable_164window: history.totals.claimable,
      atRisk_164: history.totals.atRisk,
      lost_164: history.totals.lost,
      filedGapRecoverable: returns.totals.filedGapRecoverable,
      blockedInPortal: overview.breakdown.blockedInPortal,
      unbookedInWindow: overview.unbookedInWindow,
      pastCutoffTax: overview.pastCutoffTax,
      suppliers_distinct: vendors?.totals.vendors ?? null,
      reversal180AtRisk: eligible.flagged.reversal180AtRisk,
    }
    console.log(`checked ${short}…  (${failures.filter((f) => f.user === short).length} drift${failures.filter((f) => f.user === short).length === 1 ? "" : "s"})`)
  }

  if (snapshot) {
    const stamp = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "")
    const path = snapPathArg ?? `snapshots/numbers-${stamp}.json`
    mkdirSync(resolve(process.cwd(), path, ".."), { recursive: true })
    writeFileSync(resolve(process.cwd(), path), JSON.stringify(snapshots, null, 2))
    console.log(`\nsnapshot → ${path}`)
  }

  if (failures.length) {
    console.error(`\n✗ ${failures.length} invariant failure(s):\n`)
    for (const f of failures) {
      console.error(`  [${f.user}] ${f.invariant}\n      expected ${f.expected}  actual ${f.actual}  (Δ ${f.delta})`)
    }
    process.exit(1)
  }
  console.log(`\n✓ all invariants hold across ${userIds.length} user(s)`)
}

main().catch((e) => {
  console.error("verify-numbers crashed:", e)
  process.exit(1)
})
