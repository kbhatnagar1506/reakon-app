export const runtime = "nodejs"

import { cookies } from "next/headers"
import Link from "next/link"
import { Plug } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getGstReturns } from "@/lib/gst/returns"
import { getFilingStatus } from "@/lib/gst/periods"
import GstView from "./GstView"
import ComplianceBanner from "../_components/ComplianceBanner"
import IncompletePeriods from "../_components/IncompletePeriods"

export default async function GstPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  const conn = await getConnectionView(session!.user_id).catch(() => null)
  const gstActive = conn?.status === "active"
  const [returns, filing] = gstActive
    ? await Promise.all([
        getGstReturns(session!.user_id).catch(() => null),
        getFilingStatus(session!.user_id).catch(() => null),
      ])
    : [null, null]

  if (!gstActive || !returns || returns.filingsTracked === 0) {
    return (
      <div className="p-8 max-w-2xl">
        <h1 className="text-2xl font-semibold text-gray-900 mb-2">My GST</h1>
        <p className="text-sm text-gray-400 mb-6">Your GST portal, in plain English.</p>
        <div className="rounded-xl border border-black bg-black flex items-start gap-4 px-5 py-4">
          <div className="mt-0.5 w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center flex-shrink-0">
            <Plug className="w-5 h-5 text-white" />
          </div>
          <div className="flex-1">
            <p className="text-sm font-semibold text-white">Connect your GST account</p>
            <p className="text-sm mt-1 text-white/60 leading-relaxed">
              Once connected, Reakon reads your last 12 months of filings — sales, tax paid, and
              the credit you can claim — and explains them here in simple language.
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
      <GstView returns={returns} gstin={conn?.gstin ?? null} legalName={conn?.legalName ?? null} />
      {filing && <IncompletePeriods filing={filing} />}
    </div>
  )
}
