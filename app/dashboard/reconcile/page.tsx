export const runtime = "nodejs"

import { cookies } from "next/headers"
import { Plug } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getReconciliation } from "@/lib/gst/reconcile"
import { GradientPanel, Pill, Reveal } from "@/app/dashboard/_components/ui"
import ReconcileView from "./ReconcileView"

export const metadata = { title: "Reconciliation" }

export default async function ReconcilePage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  // conn + reconciliation in parallel — connected users skip a serial round trip; the
  // view is discarded when the account isn't active, so the disconnected UI is unchanged.
  const [conn, viewRaw] = await Promise.all([
    getConnectionView(session!.user_id).catch(() => null),
    getReconciliation(session!.user_id).catch(() => null),
  ])
  const gstActive = conn?.status === "active"
  const view = gstActive ? viewRaw : null

  if (!gstActive || !view) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
        <Reveal>
          <h1 className="text-2xl font-semibold text-gray-900">Reconciliation</h1>
          <p className="mt-1 text-sm text-gray-500">
            Your forwarded bills, matched against what your vendors actually filed.
          </p>
        </Reveal>

        <Reveal delay={90} className="mt-6">
          <GradientPanel tone="blue" icon={Plug}>
            <p className="text-lg font-semibold text-gray-900">Connect your GST account</p>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-600">
              Reconciliation matches the bills you forward on WhatsApp against what your vendors actually filed in your
              GSTR-2B/2A — so you can see, at a glance, that every rupee of credit is accounted for.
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
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
      <ReconcileView view={view} />
    </div>
  )
}
