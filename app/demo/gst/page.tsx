// Demo · My GST
import GstView from "../../dashboard/gst/GstView"
import ComplianceBanner from "../../dashboard/_components/ComplianceBanner"
import IncompletePeriods from "../../dashboard/_components/IncompletePeriods"
import { demoReturns, demoMonthInvoices, demoGstin, demoLegalName, demoFilingStatus } from "@/lib/demo/data"

export const metadata = { title: "My GST (Demo)" }

export default function DemoGstPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <ComplianceBanner filing={demoFilingStatus} />
      <GstView
        returns={demoReturns}
        gstin={demoGstin}
        legalName={demoLegalName}
        demo
        demoInvoices={demoMonthInvoices}
      />
      <IncompletePeriods filing={demoFilingStatus} />
    </div>
  )
}
