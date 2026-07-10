export const runtime = "nodejs"

import { cookies } from "next/headers"
import { Plug } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getImsInbox } from "@/lib/gst/ims"
import { Reveal, GradientPanel, Pill } from "@/app/dashboard/_components/ui"
import ImsView from "./ImsView"

export const metadata = { title: "IMS" }

export default async function ImsPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  // conn + inbox in parallel — connected users skip a serial round trip; the inbox is
  // discarded when the account isn't active, so the disconnected UI is unchanged.
  const [conn, inboxRaw] = await Promise.all([
    getConnectionView(session!.user_id).catch(() => null),
    getImsInbox(session!.user_id).catch(() => null),
  ])
  const gstActive = conn?.status === "active"
  const inbox = gstActive ? inboxRaw : null

  if (!gstActive || !inbox) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
        <Reveal>
          <h1 className="text-2xl font-semibold text-gray-900">Invoice Management (IMS)</h1>
          <p className="mt-1 text-sm text-gray-500">
            Accept, reject or hold supplier invoices before they flow into your GSTR-2B.
          </p>
        </Reveal>
        <Reveal delay={90} className="mt-6">
          <GradientPanel tone="blue" icon={Plug}>
            <p className="text-lg font-semibold text-gray-900">Connect your GST account</p>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-600">
              IMS is the GST inbox where supplier invoices wait for your Accept / Reject / Pending before
              your GSTR-2B is drafted. Connect to action them here — no portal login needed.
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
      <ImsView inbox={inbox} />
    </div>
  )
}
