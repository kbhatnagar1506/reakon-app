export const runtime = "nodejs"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import Link from "next/link"
import { Phone, Mail, Briefcase, Landmark, ShieldCheck, ShieldAlert, Plug, ArrowRight } from "lucide-react"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { getConnectionView } from "@/lib/gst/auth"
import LogoutButton from "../LogoutButton"

const CARD =
  "rounded-2xl bg-white border border-gray-100 shadow-[0_1px_3px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.10)]"

function Row({ icon: Icon, label, value }: { icon: typeof Phone; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 px-5 py-3.5">
      <Icon className="h-4 w-4 flex-shrink-0 text-gray-400" />
      <span className="w-28 flex-shrink-0 text-sm text-gray-500">{label}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">{value}</span>
    </div>
  )
}

export default async function SettingsPage() {
  const token = (await cookies()).get("reakon_session")?.value
  const session = token ? await getSession(token) : null
  if (!session) redirect("/")

  const supabase = createServerClient()
  const [{ data: user }, conn] = await Promise.all([
    supabase.from("users").select("name, phone, email, role").eq("id", session.user_id).single(),
    getConnectionView(session.user_id).catch(() => null),
  ])

  const name = (user?.name as string) || "Your account"
  const initials = name.split(" ").filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "U"
  const role = user?.role ? (user.role as string).replace(/_/g, " ") : null

  const connected = conn?.status === "active"
  const expired = conn?.status === "expired"

  return (
    <div className="reveal p-8 max-w-2xl">
      <h1 className="mb-1 text-2xl font-semibold text-gray-900">Account settings</h1>
      <p className="mb-6 text-sm text-gray-500">Manage your profile and GST connection.</p>

      {/* Profile */}
      <div className={`${CARD} overflow-hidden`}>
        <div className="flex items-center gap-4 border-b border-gray-50 px-5 py-5">
          <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl bg-gray-900 text-base font-semibold text-white">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold text-gray-900">{name}</p>
            {role && <p className="mt-0.5 text-sm capitalize text-gray-500">{role}</p>}
          </div>
        </div>
        <div className="divide-y divide-gray-50">
          {user?.phone && <Row icon={Phone} label="Phone" value={`+91 ${user.phone}`} />}
          {user?.email && <Row icon={Mail} label="Email" value={user.email as string} />}
          {role && <Row icon={Briefcase} label="Role" value={role} />}
        </div>
      </div>

      {/* GST connection */}
      <div className={`${CARD} mt-5 overflow-hidden`}>
        <div className="flex items-center justify-between gap-3 border-b border-gray-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Landmark className="h-4 w-4 text-gray-400" />
            <h2 className="text-sm font-semibold text-gray-900">GST connection</h2>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              connected
                ? "border-emerald-100 bg-emerald-50 text-emerald-700"
                : expired
                  ? "border-amber-100 bg-amber-50 text-amber-700"
                  : "border-gray-200 bg-gray-50 text-gray-500"
            }`}
          >
            {connected ? <ShieldCheck className="h-3.5 w-3.5" /> : expired ? <ShieldAlert className="h-3.5 w-3.5" /> : <Plug className="h-3.5 w-3.5" />}
            {connected ? "Connected" : expired ? "Session expired" : "Not connected"}
          </span>
        </div>
        {conn?.gstin || conn?.legalName ? (
          <div className="divide-y divide-gray-50">
            {conn?.legalName && <Row icon={Briefcase} label="Legal name" value={conn.legalName} />}
            {conn?.gstin && <Row icon={Landmark} label="GSTIN" value={conn.gstin} />}
          </div>
        ) : (
          <p className="px-5 py-4 text-sm text-gray-500">No GST account linked yet.</p>
        )}
        <div className="border-t border-gray-50 px-5 py-3.5">
          <Link
            href="/dashboard/connectors"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 transition-colors hover:text-black"
          >
            {connected ? "Manage connection" : expired ? "Reconnect GST account" : "Connect GST account"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Sign out */}
      <div className="mt-5 max-w-xs">
        <LogoutButton />
      </div>
    </div>
  )
}
