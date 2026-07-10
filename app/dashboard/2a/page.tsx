export const runtime = "nodejs"

import { cookies } from "next/headers"
import { Plug } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getLive2a } from "@/lib/gst/sync2a"
import { Reveal, GradientPanel, Pill } from "@/app/dashboard/_components/ui"
import Gstr2aView from "./Gstr2aView"

export const metadata = { title: "2A Live" }

export default async function TwoAPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  // conn + 2A data in parallel — connected users skip a serial round trip; the data is
  // discarded when the account isn't active, so the disconnected UI is unchanged.
  const [conn, dataRaw] = await Promise.all([
    getConnectionView(session!.user_id).catch(() => null),
    getLive2a(session!.user_id).catch(() => null),
  ])
  const gstActive = conn?.status === "active"
  const data = gstActive ? dataRaw : null

  if (!gstActive || !data) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-gray-900">GSTR-2A — Live</h1>
          <p className="mt-1 text-sm text-gray-500">
            The live view of which vendor invoices have shown up this month, ahead of your 2B.
          </p>
        </div>
        <Reveal>
          <GradientPanel tone="blue" icon={Plug}>
            <p className="text-base font-semibold text-gray-900">Connect your GST account</p>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-600">
              GSTR-2A updates daily as your suppliers file, so you can watch your input credit build before your 2B
              locks. Connect to turn this view on.
            </p>
            <div className="mt-4">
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
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <Gstr2aView data={data} />
    </div>
  )
}
