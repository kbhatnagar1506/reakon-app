export const runtime = "nodejs"

import { cookies } from "next/headers"
import Link from "next/link"
import { Plug, ArrowRight } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getGstReturns } from "@/lib/gst/returns"
import { getFilingStatus } from "@/lib/gst/periods"
import GstView from "./GstView"
import ComplianceBanner from "../_components/ComplianceBanner"
import IncompletePeriods from "../_components/IncompletePeriods"
import { Reveal, CARD_SHADOW } from "../_components/ui"

export const metadata = { title: "My GST" }

export default async function GstPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  // Fetch the connection AND the page data in one parallel batch instead of waiting
  // for the connection first — connected users (the hot path) skip a serial round trip.
  // The data is discarded if the account isn't active, so the disconnected UI is unchanged.
  const [conn, returnsRaw, filingRaw] = await Promise.all([
    getConnectionView(session!.user_id).catch(() => null),
    getGstReturns(session!.user_id).catch(() => null),
    getFilingStatus(session!.user_id).catch(() => null),
  ])
  const gstActive = conn?.status === "active"
  const returns = gstActive ? returnsRaw : null
  const filing = gstActive ? filingRaw : null

  if (!gstActive || !returns || returns.filingsTracked === 0) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
        <Reveal>
          <h1 className="text-2xl font-semibold text-gray-900">My GST</h1>
          <p className="mt-1 text-sm text-gray-500">Your GST portal, in plain English.</p>
        </Reveal>
        <Reveal delay={80} className="mt-6">
          <div
            className="flex items-start gap-4 rounded-2xl border border-gray-900 bg-gray-900 px-6 py-5"
            style={{ boxShadow: CARD_SHADOW }}
          >
            <span className="mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
              <Plug className="h-6 w-6 text-white" />
            </span>
            <div className="flex-1">
              <p className="text-base font-semibold text-white">Connect your GST account</p>
              <p className="mt-1.5 text-sm leading-relaxed text-white/60">
                Once connected, Reakon reads your last 12 months of filings — sales, tax paid, and
                the credit you can claim — and explains them here in simple language.
              </p>
              <Link
                href="/dashboard/connectors"
                className="group mt-4 inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-medium text-gray-900 transition-all hover:bg-gray-100"
              >
                Connect GST account
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
        </Reveal>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      {filing && <ComplianceBanner filing={filing} />}
      <GstView returns={returns} gstin={conn?.gstin ?? null} legalName={conn?.legalName ?? null} />
      {filing && <IncompletePeriods filing={filing} />}
    </div>
  )
}
