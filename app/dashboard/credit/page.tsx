export const runtime = "nodejs"

import { cookies } from "next/headers"
import Link from "next/link"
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

export default async function CreditPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  const conn = await getConnectionView(session!.user_id).catch(() => null)
  const gstActive = conn?.status === "active"
  const [data, history, filing, unclaimed] = gstActive
    ? await Promise.all([
        getCreditData(session!.user_id).catch(() => null),
        getCreditHistory(session!.user_id).catch(() => null),
        getFilingStatus(session!.user_id).catch(() => null),
        getUnclaimedItc(session!.user_id).catch(() => null),
      ])
    : [null, null, null, null]

  if (!gstActive || !data || !history) {
    return (
      <div className="p-8 max-w-2xl">
        <h1 className="text-2xl font-semibold text-gray-900 mb-6">Input Tax Credit</h1>
        <div className="rounded-xl border border-black bg-black flex items-start gap-4 px-5 py-4">
          <div className="mt-0.5 w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center flex-shrink-0">
            <Plug className="w-5 h-5 text-white" />
          </div>
          <div className="flex-1">
            <p className="text-sm font-semibold text-white">Connect your GST account</p>
            <p className="text-sm mt-1 text-white/60 leading-relaxed">
              Reakon reads your GSTR-2B to track Input Tax Credit across the last 12 months.
            </p>
            <Link href="/dashboard/connectors"
              className="inline-block mt-3 text-sm font-medium px-4 py-2 rounded-lg bg-white text-black hover:bg-gray-100 transition-colors">
              Connect GST account →
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="p-8 max-w-6xl">
      {filing && <ComplianceBanner filing={filing} />}
      {unclaimed && <UnclaimedItcSection unclaimed={unclaimed} />}
      <CreditDashboard data={data} history={history} gstin={conn?.gstin ?? null} />
    </div>
  )
}
