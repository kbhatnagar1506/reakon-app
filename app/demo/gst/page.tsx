// Demo · My GST
import GstView from "../../dashboard/gst/GstView"
import { demoReturns, demoMonthInvoices, demoGstin, demoLegalName } from "@/lib/demo/data"

export default function DemoGstPage() {
  return (
    <div className="p-8 max-w-6xl">
      <GstView
        returns={demoReturns}
        gstin={demoGstin}
        legalName={demoLegalName}
        demo
        demoInvoices={demoMonthInvoices}
      />
    </div>
  )
}
