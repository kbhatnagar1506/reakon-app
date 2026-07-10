export const runtime = "nodejs"

import { cookies } from "next/headers"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { getConnectionView } from "@/lib/gst/auth"
import { getOverviewVerdict } from "@/lib/gst/overview-verdict"
import { getLatestBills } from "@/lib/documents"
import type { FilingStatus } from "@/lib/gst/periods"
import ComplianceBanner from "./_components/ComplianceBanner"
import CoveredVerdict from "./_components/CoveredVerdict"
import NeedsYouList from "./_components/NeedsYouList"
import OverviewBreakdown from "./_components/OverviewBreakdown"
import LatestBills from "./_components/LatestBills"
import OnboardingChecklist from "./_components/OnboardingChecklist"
import ReversalWatch from "./_components/ReversalWatch"
import DeadlinesWidget from "./_components/DeadlinesWidget"
import { get180DayWatch } from "@/lib/gst/reversal"
import { getDeadlines } from "@/lib/gst/deadlines"
import Link from "next/link"
import { Plug, ShieldAlert } from "lucide-react"

const CARD_SHADOW = {
  boxShadow: "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)",
} as const

export const metadata = { title: "Overview" }

export default async function DashboardPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  const supabase = createServerClient()
  // One parallel batch for the whole page instead of two serial ones — the heavy verdict
  // getters no longer wait for the connection check first. Their results are discarded
  // when the account isn't active, so the onboarding / not-connected UI is unchanged.
  const [{ data: user }, conn, billCountRes, verdictRaw, latestBillsRaw, reversalRaw, deadlinesRaw] = await Promise.all([
    supabase.from("users").select("phone, email, name, role").eq("id", session!.user_id).single(),
    getConnectionView(session!.user_id).catch(() => null),
    // Total bills forwarded (any status, not soft-deleted) — drives onboarding step 2.
    supabase
      .from("documents")
      .select("id", { count: "exact", head: true })
      .eq("user_id", session!.user_id)
      .is("deleted_at", null),
    getOverviewVerdict(session!.user_id).catch(() => null),
    getLatestBills(session!.user_id).catch(() => []),
    get180DayWatch(session!.user_id).catch(() => null),
    getDeadlines(session!.user_id).catch(() => null),
  ])

  const gstActive  = conn?.status === "active"
  const gstExpired = conn?.status === "expired"
  const billCount  = billCountRes.count ?? 0

  // Onboarding is complete once GST is connected AND at least one bill exists.
  const onboarded = gstActive && billCount > 0

  const verdict       = gstActive ? verdictRaw : null
  const latestBills   = gstActive ? latestBillsRaw : []
  const reversalWatch = gstActive ? reversalRaw : null
  const deadlines     = gstActive ? deadlinesRaw : null

  // ComplianceBanner reads only filing.backlog; synthesize a minimal, well-typed
  // FilingStatus from the verdict's backlog slice so we don't re-query.
  const filing: FilingStatus | null = verdict
    ? { periods: [], incomplete: [], backlog: verdict.backlog, hasGaps: verdict.backlog != null }
    : null

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Overview</h1>

      {/* New-user onboarding — until GST is connected AND a first bill is in.
          Skipped when the session is merely expired (that's the reconnect banner below). */}
      {!onboarded && !gstExpired && (
        <OnboardingChecklist
          gstConnected={gstActive}
          billsCaptured={billCount}
          waNumber={process.env.TWILIO_WHATSAPP_NUMBER ?? null}
          userName={user?.name ?? null}
        />
      )}

      {/* GST reconnect banner — only for an expired session (never-connected is covered by onboarding above) */}
      {gstExpired && (
        <div
          className={`mb-6 rounded-xl border flex items-start gap-4 px-5 py-4 ${
            gstExpired
              ? "bg-orange-50 border-orange-200"
              : "bg-black border-black"
          }`}
        >
          <div
            className={`mt-0.5 w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
              gstExpired ? "bg-orange-100" : "bg-white/10"
            }`}
          >
            {gstExpired
              ? <ShieldAlert className="w-5 h-5 text-orange-600" />
              : <Plug className="w-5 h-5 text-white" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className={`text-sm font-semibold ${gstExpired ? "text-orange-900" : "text-white"}`}>
              {gstExpired ? "Your GST session expired" : "Connect your GST account"}
            </p>
            <p className={`text-sm mt-1 leading-relaxed ${gstExpired ? "text-orange-700" : "text-white/60"}`}>
              {gstExpired
                ? "Reconnect to resume reading your GSTR-2A / 2B and protecting your Input Tax Credit."
                : "Let Reakon read your GSTR-2A / 2B to protect your Input Tax Credit automatically."}
            </p>
            <Link
              href="/dashboard/connectors"
              className={`inline-block mt-3 text-sm font-medium px-4 py-2 rounded-lg transition-colors ${
                gstExpired
                  ? "bg-orange-600 hover:bg-orange-700 text-white"
                  : "bg-white hover:bg-gray-100 text-black"
              }`}
            >
              {gstExpired ? "Reconnect GST account →" : "Connect GST account →"}
            </Link>
          </div>
        </div>
      )}

      {/* Deadlines — compact card, renders only when something is overdue / due this week */}
      {gstActive && deadlines && <DeadlinesWidget view={deadlines} />}

      {/* 180-day reversal watch — renders only when a bill is near/past its deadline */}
      {gstActive && reversalWatch && <ReversalWatch watch={reversalWatch} />}

      {gstActive && verdict && filing && (
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          {/* Main column — the verdict + needs-you + breakdown */}
          <div className="min-w-0 flex-1 lg:max-w-3xl">
          {/* 2 · Red backlog ribbon — renders only when filing.backlog is set */}
          <ComplianceBanner
            filing={filing}
            pastCutoffTax={verdict.pastCutoffTax}
            latestPeriodLabel={verdict.latestPeriodLabel ?? undefined}
          />

          {/* 3 · Emerald hero — the calm "watching your credit" verdict */}
          <CoveredVerdict
            eligible={verdict.eligible}
            confirmedSlice={verdict.confirmedSlice}
            watching={verdict.watching}
            needsYouCount={verdict.needsYouCount}
            allClear={verdict.allClear}
            billsCaptured={verdict.billsCaptured}
          />

          {/* 4 · Ranked exception cards + recoverable-now line */}
          <NeedsYouList
            cards={verdict.needsYou}
            recoverableNow={verdict.recoverableNow}
            atRiskOutside={verdict.atRiskOutside}
            topVendorName={verdict.topVendorName}
            nearestDeadline={verdict.nearestDeadline}
          />

          {/* 5 · Collapsed breakdown + recent periods + paused chips */}
          <OverviewBreakdown
            breakdown={verdict.breakdown}
            periods={verdict.periods}
            pausedPeriods={verdict.pausedPeriods}
            eligible={verdict.eligible}
          />

          {/* 6 · WhatsApp forward spine — calm emerald-tinted footer */}
          <div
            className="mt-8 flex items-start gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 px-5 py-4"
            style={CARD_SHADOW}
          >
            <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-emerald-100">
              <svg viewBox="0 0 24 24" className="h-5 w-5 fill-emerald-600" aria-hidden="true">
                <path d="M.057 24l1.687-6.163a11.867 11.867 0 0 1-1.587-5.946C.16 5.335 5.495 0 12.05 0a11.817 11.817 0 0 1 8.413 3.488 11.824 11.824 0 0 1 3.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 0 1-5.688-1.448L.057 24zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884a9.86 9.86 0 0 0 1.51 5.26l-.999 3.648 3.728-.978zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
              </svg>
            </span>
            <div className="text-sm leading-relaxed text-emerald-800">
              Forward your bills to Reakon on WhatsApp and we&apos;ll match them to your 2B automatically.{" "}
              <span className="font-semibold">{verdict.billsCaptured} bills captured so far.</span>
            </div>
          </div>
          </div>

          {/* Right rail — recently forwarded bills with thumbnails */}
          <aside className="w-full flex-shrink-0 lg:sticky lg:top-8 lg:w-96">
            <LatestBills bills={latestBills} />
          </aside>
        </div>
      )}
    </div>
  )
}
