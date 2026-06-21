export const runtime = "nodejs"

import { cookies } from "next/headers"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { getConnectionView } from "@/lib/gst/auth"
import { getItcOverview } from "@/lib/gst/overview"
import ItcOverviewSection from "./ItcOverviewSection"
import Link from "next/link"
import { Plug, ShieldAlert } from "lucide-react"

export default async function DashboardPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  const supabase = createServerClient()
  const [{ data: user }, conn] = await Promise.all([
    supabase.from("users").select("phone, email, name, role").eq("id", session!.user_id).single(),
    getConnectionView(session!.user_id).catch(() => null),
  ])

  const gstActive  = conn?.status === "active"
  const gstExpired = conn?.status === "expired"

  const itcOverview = gstActive ? await getItcOverview(session!.user_id).catch(() => null) : null

  return (
    <div className="p-8 max-w-4xl">
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Overview</h1>

      {/* GST connect banner — hidden once active */}
      {!gstActive && (
        <div
          className={`mb-6 rounded-xl border flex items-start gap-4 px-5 py-4 ${
            gstExpired
              ? "bg-orange-50 border-orange-200"
              : "bg-black border-black"
          }`}
        >
          <div
            className={`mt-0.5 w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
              gstExpired ? "bg-orange-100" : "bg-white/10"
            }`}
          >
            {gstExpired
              ? <ShieldAlert className="w-5 h-5 text-orange-600" />
              : <Plug className="w-5 h-5 text-white" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className={`text-sm font-semibold ${gstExpired ? "text-orange-900" : "text-white"}`}>
              {gstExpired ? "Your GST session expired" : "Connect your GST account"}
            </p>
            <p className={`text-sm mt-1 leading-relaxed ${gstExpired ? "text-orange-700" : "text-white/60"}`}>
              {gstExpired
                ? "Reconnect to resume reading your GSTR-2A / 2B and protecting your Input Tax Credit."
                : "Let Reakon read your GSTR-2A / 2B to protect your Input Tax Credit automatically."}
            </p>
            <Link
              href="/dashboard/connectors"
              className={`inline-block mt-3 text-sm font-medium px-4 py-2 rounded-lg transition-colors ${
                gstExpired
                  ? "bg-orange-600 hover:bg-orange-700 text-white"
                  : "bg-white hover:bg-gray-100 text-black"
              }`}
            >
              {gstExpired ? "Reconnect GST account →" : "Connect GST account →"}
            </Link>
          </div>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
        {user?.name && (
          <div className="flex justify-between items-center px-5 py-3.5 text-sm">
            <span className="text-gray-500">Name</span>
            <span className="font-medium text-gray-900">{user.name}</span>
          </div>
        )}
        {user?.phone && (
          <div className="flex justify-between items-center px-5 py-3.5 text-sm">
            <span className="text-gray-500">WhatsApp</span>
            <span className="font-medium text-gray-900">+91 {user.phone}</span>
          </div>
        )}
        {user?.email && (
          <div className="flex justify-between items-center px-5 py-3.5 text-sm">
            <span className="text-gray-500">Email</span>
            <span className="font-medium text-gray-900">{user.email}</span>
          </div>
        )}
        <div className="flex justify-between items-center px-5 py-3.5 text-sm">
          <span className="text-gray-500">Role</span>
          <span className="font-medium text-gray-900 capitalize">{user?.role?.replace("_", " ")}</span>
        </div>
      </div>

      {gstActive && itcOverview && <ItcOverviewSection initial={itcOverview} />}

      {gstActive && (
        <div className="mt-6 bg-gray-50 border border-gray-200 rounded-xl px-5 py-4">
          <p className="text-sm text-gray-500 leading-relaxed">
            Forward bills and invoices to your Reakon WhatsApp number to start protecting your GST credit.
          </p>
        </div>
      )}
    </div>
  )
}
