export const runtime = "nodejs"

import { cookies } from "next/headers"
import { Plug } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getDeadlines } from "@/lib/gst/deadlines"
import { GradientPanel, Pill, Reveal } from "@/app/dashboard/_components/ui"
import DeadlinesView from "./DeadlinesView"

export const metadata = { title: "Deadlines" }

export default async function DeadlinesPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  // conn + deadlines in parallel — connected users skip a serial round trip; the view is
  // discarded when the account isn't active, so the disconnected UI is unchanged.
  const [conn, viewRaw] = await Promise.all([
    getConnectionView(session!.user_id).catch(() => null),
    getDeadlines(session!.user_id).catch(() => null),
  ])
  const gstActive = conn?.status === "active"
  const view = gstActive ? viewRaw : null

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl">
      <Reveal>
        <h1 className="text-2xl font-semibold text-gray-900">Deadlines</h1>
        <p className="mt-1 text-sm text-gray-500">
          Every GST clock you&apos;re running against — filings, IMS, ITC limits and payments — sorted by date.
        </p>
      </Reveal>

      {!gstActive || !view ? (
        <Reveal delay={90} className="mt-6">
          <GradientPanel tone="blue" icon={Plug}>
            <p className="text-lg font-semibold text-gray-900">Connect your GST account</p>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-600">
              Once your GST account is linked, Reakon tracks every statutory deadline — GSTR-1 (11th), GSTR-3B (20th),
              IMS deemed-acceptance (14th), the Section 16(4) ITC limit and 180-day payment reversals — and flags what
              needs you, when.
            </p>
            <div className="group mt-4 inline-flex">
              <Pill href="/dashboard/connectors" tone="blue">Connect GST account</Pill>
            </div>
          </GradientPanel>
        </Reveal>
      ) : (
        <div className="mt-6">
          <DeadlinesView view={view} />
        </div>
      )}
    </div>
  )
}
