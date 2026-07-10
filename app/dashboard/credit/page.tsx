export const runtime = "nodejs"

import { cookies } from "next/headers"
import { Plug } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getCreditData } from "@/lib/gst/invoices"
import { getCreditHistory } from "@/lib/gst/credit-history"
import { getFilingStatus } from "@/lib/gst/periods"
import { getUnclaimedItc } from "@/lib/gst/unclaimed"
import CreditDashboard from "./CreditDashboard"
import ComplianceBanner from "../_components/ComplianceBanner"
import UnclaimedItcSection from "../_components/UnclaimedItcSection"
import { GradientPanel, Pill, Reveal } from "../_components/ui"

export const metadata = { title: "ITC Tracking" }

export default async function CreditPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  // conn + all four data reads in one parallel batch — connected users skip a serial
  // round trip; results are discarded when the account isn't active (disconnected UI unchanged).
  const [conn, dataRaw, historyRaw, filingRaw, unclaimedRaw] = await Promise.all([
    getConnectionView(session!.user_id).catch(() => null),
    getCreditData(session!.user_id).catch(() => null),
    getCreditHistory(session!.user_id).catch(() => null),
    getFilingStatus(session!.user_id).catch(() => null),
    getUnclaimedItc(session!.user_id).catch(() => null),
  ])
  const gstActive = conn?.status === "active"
  const data = gstActive ? dataRaw : null
  const history = gstActive ? historyRaw : null
  const filing = gstActive ? filingRaw : null
  const unclaimed = gstActive ? unclaimedRaw : null

  if (!gstActive || !data || !history) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
        <Reveal>
          <div className="mb-6">
            <h1 className="text-2xl font-semibold text-gray-900">Input tax credit</h1>
            <p className="mt-1 text-sm text-gray-500">Track every rupee of ITC across your last 12 months.</p>
          </div>
        </Reveal>
        <Reveal delay={80}>
          <GradientPanel tone="blue" icon={Plug}>
            <p className="text-base font-semibold text-blue-900">Connect your GST account</p>
            <p className="mt-1 max-w-md text-sm leading-relaxed text-blue-800/90">
              Reakon reads your GSTR-2B to track input tax credit across the last 12 months.
            </p>
            <div className="group mt-4 inline-flex">
              <Pill href="/dashboard/connectors" tone="blue">Connect GST account</Pill>
            </div>
          </GradientPanel>
        </Reveal>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      {filing && <ComplianceBanner filing={filing} />}
      {unclaimed && (
        <Reveal delay={60}>
          <UnclaimedItcSection unclaimed={unclaimed} />
        </Reveal>
      )}
      <CreditDashboard data={data} history={history} gstin={conn?.gstin ?? null} />
    </div>
  )
}
