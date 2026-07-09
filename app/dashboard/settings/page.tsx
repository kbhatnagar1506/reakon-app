export const runtime = "nodejs"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { Phone, Mail, Briefcase, Landmark, ShieldCheck, ShieldAlert, Plug, UserCog } from "lucide-react"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { getConnectionView } from "@/lib/gst/auth"
import { getClientCa } from "@/lib/ca/portal"
import LogoutButton from "../LogoutButton"
import AddCaCode from "../_components/AddCaCode"
import DeleteAccount from "../_components/DeleteAccount"
import { Card, Reveal, SectionHead, Pill, GradientPanel } from "../_components/ui"

function Row({ icon: Icon, label, value }: { icon: typeof Phone; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 px-5 py-3.5">
      <Icon className="h-4 w-4 flex-shrink-0 text-gray-400" />
      <span className="w-28 flex-shrink-0 text-sm text-gray-500">{label}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">{value}</span>
    </div>
  )
}

export const metadata = { title: "Settings" }

export default async function SettingsPage() {
  const token = (await cookies()).get("reakon_session")?.value
  const session = token ? await getSession(token) : null
  if (!session) redirect("/")

  const supabase = createServerClient()
  const [{ data: user }, conn, clientCa] = await Promise.all([
    supabase.from("users").select("name, phone, email, role").eq("id", session.user_id).single(),
    getConnectionView(session.user_id).catch(() => null),
    getClientCa(session.user_id).catch(() => null),
  ])

  const name = (user?.name as string) || "Your account"
  const initials = name.split(" ").filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "U"
  const role = user?.role ? (user.role as string).replace(/_/g, " ") : null

  const connected = conn?.status === "active"
  const expired = conn?.status === "expired"

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
      {/* Page title */}
      <Reveal>
        <h1 className="mb-1 text-2xl font-semibold text-gray-900">Account settings</h1>
        <p className="mb-6 text-sm text-gray-500">Manage your profile and GST connection.</p>
      </Reveal>

      {/* Hero — GST connection state is the headline */}
      <Reveal delay={60}>
        <GradientPanel
          tone={expired ? "amber" : connected ? "emerald" : "blue"}
          icon={connected ? ShieldCheck : expired ? ShieldAlert : Plug}
          className="mb-6"
        >
          {connected && (
            <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">GST connection</p>
                {connected && (
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                )}
              </div>
              <h2 className="mt-1 text-xl font-semibold text-gray-900">
                {connected ? "Connected" : expired ? "Session expired" : "Not connected"}
              </h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-gray-600">
                {connected
                  ? "Reakon is reading your GSTR-2A / 2B and protecting your ITC."
                  : expired
                    ? "Reconnect to resume reading your GSTR-2A / 2B and protecting your ITC."
                    : "Link your GST account so Reakon can read your 2A / 2B and protect your ITC."}
              </p>
            </div>
            <div className="flex-shrink-0 group">
              <Pill
                href="/dashboard/connectors"
                tone={expired ? "amber" : connected ? "emerald" : "blue"}
              >
                {connected ? "Manage" : expired ? "Reconnect" : "Connect"}
              </Pill>
            </div>
          </div>
        </GradientPanel>
      </Reveal>

      {/* Your CA — referral attribution */}
      <Reveal delay={90}>
        <div className="mb-6">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Your accountant</p>
          <AddCaCode initialCa={clientCa} />
        </div>
      </Reveal>

      {/* Profile */}
      <Reveal delay={120}>
        <SectionHead title="Profile" subtitle="Your account details." />
        <Card className="overflow-hidden">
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
        </Card>
      </Reveal>

      {/* GST connection detail */}
      <Reveal delay={180} className="mt-6">
        <SectionHead
          title="GST account"
          subtitle="The GST identity Reakon is linked to."
          action={
            <div className="group">
              <Pill
                href="/dashboard/connectors"
                tone={expired ? "amber" : connected ? "emerald" : "gray"}
              >
                {connected ? "Manage connection" : expired ? "Reconnect GST account" : "Connect GST account"}
              </Pill>
            </div>
          }
        />
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-gray-50 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <Landmark className="h-4 w-4 text-gray-400" />
              <h3 className="text-sm font-semibold text-gray-900">Linked GSTIN</h3>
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
        </Card>
      </Reveal>

      {/* Sign out */}
      <Reveal delay={240} className="mt-6">
        <SectionHead title="Session" subtitle="Sign out of Reakon on this device." />
        <Card className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <UserCog className="h-4 w-4 flex-shrink-0 text-gray-400" />
            <p className="min-w-0 truncate text-sm text-gray-600">You&apos;re signed in as {name}.</p>
          </div>
          <LogoutButton />
        </Card>
      </Reveal>

      {/* Danger zone */}
      <Reveal delay={300} className="mt-6">
        <SectionHead title="Danger zone" subtitle="Irreversible account actions." />
        <DeleteAccount />
      </Reveal>
    </div>
  )
}
