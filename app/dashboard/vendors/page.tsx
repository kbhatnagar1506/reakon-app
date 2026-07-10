export const runtime = "nodejs"

import { cookies } from "next/headers"
import { Plug } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getVendors } from "@/lib/gst/vendors"
import { Reveal, GradientPanel, Pill } from "@/app/dashboard/_components/ui"
import VendorsView from "./VendorsView"

export const metadata = { title: "Vendors" }

export default async function VendorsPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  // conn + vendors in parallel — connected users skip a serial round trip; the view is
  // discarded when the account isn't active, so the disconnected UI is unchanged.
  const [conn, viewRaw] = await Promise.all([
    getConnectionView(session!.user_id).catch(() => null),
    getVendors(session!.user_id).catch(() => null),
  ])
  const gstActive = conn?.status === "active"
  const view = gstActive ? viewRaw : null

  if (!gstActive || !view) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
        <Reveal>
          <div className="mb-5">
            <h1 className="text-2xl font-semibold text-gray-900">Vendors</h1>
            <p className="mt-1 text-sm text-gray-500">
              Every supplier across your bills and GSTR-2B/2A — once your GST account is connected.
            </p>
          </div>
        </Reveal>
        <Reveal delay={60}>
          <GradientPanel tone="blue" icon={Plug}>
            <p className="text-base font-semibold text-gray-900">Connect your GST account</p>
            <p className="mt-1 max-w-md text-sm leading-relaxed text-gray-600">
              Once connected, every supplier shows up here — who&apos;s filed, who hasn&apos;t, and exactly how much of
              your input credit each one is putting at risk.
            </p>
            <div className="mt-4 group inline-flex">
              <Pill href="/dashboard/connectors" tone="blue">
                Connect GST account
              </Pill>
            </div>
          </GradientPanel>
        </Reveal>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
      <VendorsView view={view} />
    </div>
  )
}
