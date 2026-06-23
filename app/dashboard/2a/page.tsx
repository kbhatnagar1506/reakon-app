export const runtime = "nodejs"

import { cookies } from "next/headers"
import Link from "next/link"
import { Plug } from "lucide-react"
import { getSession } from "@/lib/session"
import { getConnectionView } from "@/lib/gst/auth"
import { getLive2a } from "@/lib/gst/sync2a"
import Gstr2aView from "./Gstr2aView"

export default async function TwoAPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  const conn = await getConnectionView(session!.user_id).catch(() => null)
  const gstActive = conn?.status === "active"
  const data = gstActive ? await getLive2a(session!.user_id).catch(() => null) : null

  if (!gstActive || !data) {
    return (
      <div className="p-8 max-w-2xl">
        <h1 className="text-2xl font-semibold text-gray-900 mb-6">GSTR-2A — Live</h1>
        <div className="rounded-xl border border-black bg-black flex items-start gap-4 px-5 py-4">
          <div className="mt-0.5 w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center flex-shrink-0">
            <Plug className="w-5 h-5 text-white" />
          </div>
          <div className="flex-1">
            <p className="text-sm font-semibold text-white">Connect your GST account</p>
            <p className="text-sm mt-1 text-white/60 leading-relaxed">
              GSTR-2A is the live view of which vendor invoices have shown up this month — it updates daily as your
              suppliers file. Connect to watch it before your 2B locks.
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
      <Gstr2aView data={data} />
    </div>
  )
}
