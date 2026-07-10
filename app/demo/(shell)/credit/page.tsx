// Demo · ITC Tracking
import CreditDashboard from "@/app/dashboard/credit/CreditDashboard"
import ComplianceBanner from "@/app/dashboard/_components/ComplianceBanner"
import UnclaimedItcSection from "@/app/dashboard/_components/UnclaimedItcSection"
import { demoCreditData, demoCreditHistory, demoGstin, demoFilingStatus, demoUnclaimed } from "@/lib/demo/data"

export const metadata = { title: "ITC Tracking (Demo)" }

export default function DemoCreditPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <ComplianceBanner filing={demoFilingStatus} />
      <UnclaimedItcSection unclaimed={demoUnclaimed} />
      <CreditDashboard data={demoCreditData} history={demoCreditHistory} gstin={demoGstin} demo />
    </div>
  )
}
