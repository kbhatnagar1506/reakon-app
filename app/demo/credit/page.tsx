// Demo · ITC Tracking
import CreditDashboard from "../../dashboard/credit/CreditDashboard"
import { demoCreditData, demoCreditHistory, demoGstin } from "@/lib/demo/data"

export default function DemoCreditPage() {
  return (
    <div className="p-8 max-w-6xl">
      <CreditDashboard data={demoCreditData} history={demoCreditHistory} gstin={demoGstin} demo />
    </div>
  )
}
