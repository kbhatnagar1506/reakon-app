// Demo · Overview — mirrors app/dashboard/page.tsx exactly, using static demo data.
import { demoOverviewVerdict, demoDocs } from "@/lib/demo/data"
import ComplianceBanner from "@/app/dashboard/_components/ComplianceBanner"
import CoveredVerdict from "@/app/dashboard/_components/CoveredVerdict"
import NeedsYouList from "@/app/dashboard/_components/NeedsYouList"
import OverviewBreakdown from "@/app/dashboard/_components/OverviewBreakdown"
import LatestBills from "@/app/dashboard/_components/LatestBills"
import type { LatestBill } from "@/lib/documents"

const CARD_SHADOW = {
  boxShadow: "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)",
} as const

const demoLatestBills: LatestBill[] = demoDocs.slice(0, 4).map((d) => ({
  id: d.id,
  vendor: d.extraction?.vendor_name ?? null,
  amount: d.extraction?.total_amount ?? null,
  mimeType: "image/jpeg",
  isImage: true,
  thumbUrl: null,
  invoiceNo: d.extraction?.invoice_number ?? null,
  invoiceDate: d.extraction?.invoice_date ?? null,
  itcAmount: d.extraction?.itc_amount ?? null,
  scenario: (d.extraction?.itc_scenario as LatestBill["scenario"]) ?? null,
  blocked: d.extraction?.itc_blocked ?? false,
  blockedCategory: d.extraction?.blocked_category ?? null,
  docType: d.extraction?.document_type ?? "tax_invoice",
  createdAt: new Date().toISOString(),
}))

const verdict = demoOverviewVerdict
const filing = { periods: [], incomplete: [], backlog: verdict.backlog, hasGaps: verdict.backlog != null }

export const metadata = { title: "Product Demo" }

export default function DemoOverviewPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Overview</h1>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Main column */}
        <div className="min-w-0 flex-1 lg:max-w-3xl">
          <ComplianceBanner
            filing={filing}
            pastCutoffTax={verdict.pastCutoffTax}
            latestPeriodLabel={verdict.latestPeriodLabel ?? undefined}
          />

          <CoveredVerdict
            eligible={verdict.eligible}
            confirmedSlice={verdict.confirmedSlice}
            watching={verdict.watching}
            needsYouCount={verdict.needsYouCount}
            allClear={verdict.allClear}
            billsCaptured={verdict.billsCaptured}
          />

          <NeedsYouList
            cards={verdict.needsYou}
            recoverableNow={verdict.recoverableNow}
            atRiskOutside={verdict.atRiskOutside}
            topVendorName={verdict.topVendorName}
            nearestDeadline={verdict.nearestDeadline}
          />

          <OverviewBreakdown
            breakdown={verdict.breakdown}
            periods={verdict.periods}
            pausedPeriods={verdict.pausedPeriods}
            eligible={verdict.eligible}
          />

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

        {/* Right rail */}
        <aside className="w-full flex-shrink-0 lg:sticky lg:top-8 lg:w-96">
          <LatestBills bills={demoLatestBills} />
        </aside>
      </div>
    </div>
  )
}
