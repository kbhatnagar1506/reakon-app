// Demo · Account settings — the always-demo counterpart of /dashboard/settings.
// Self-contained: reuses the presentational UI with synthetic data, and drops the
// auth-bound bits (real logout, delete account, CA-code capture) that need a session.

import { Phone, Mail, Briefcase, Landmark, ShieldCheck, Sparkles } from "lucide-react"
import { Card, Reveal, SectionHead, Pill, GradientPanel } from "@/app/dashboard/_components/ui"
import { demoUser, demoGstin, demoLegalName } from "@/lib/demo/data"

export const metadata = { title: "Account settings (Demo)" }

function Row({ icon: Icon, label, value }: { icon: typeof Phone; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 px-5 py-3.5">
      <Icon className="h-4 w-4 flex-shrink-0 text-gray-400" />
      <span className="w-28 flex-shrink-0 text-sm text-gray-500">{label}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">{value}</span>
    </div>
  )
}

export default function DemoSettingsPage() {
  const name = demoUser.name
  const initials = name.split(" ").filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase()
  const role = demoUser.role.replace(/_/g, " ")

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
      <Reveal>
        <h1 className="mb-1 text-2xl font-semibold text-gray-900">Account settings</h1>
        <p className="mb-6 text-sm text-gray-500">Manage your profile and GST connection.</p>
      </Reveal>

      {/* GST connection — connected, the happy-path demo state */}
      <Reveal delay={60}>
        <GradientPanel tone="emerald" icon={ShieldCheck} className="mb-6">
          <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">GST connection</p>
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
              </div>
              <h2 className="mt-1 text-xl font-semibold text-gray-900">Connected</h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-gray-600">
                Reakon is reading your GSTR-2A / 2B and protecting your ITC.
              </p>
            </div>
            <div className="flex-shrink-0 group">
              <Pill href="/demo/connectors" tone="emerald">Manage</Pill>
            </div>
          </div>
        </GradientPanel>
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
              <p className="mt-0.5 text-sm capitalize text-gray-500">{role}</p>
            </div>
          </div>
          <div className="divide-y divide-gray-50">
            <Row icon={Phone} label="Phone" value={`+91 ${demoUser.phone}`} />
            <Row icon={Mail} label="Email" value={demoUser.email} />
            <Row icon={Briefcase} label="Role" value={role} />
          </div>
        </Card>
      </Reveal>

      {/* GST account */}
      <Reveal delay={180} className="mt-6">
        <SectionHead title="GST account" subtitle="The GST identity Reakon is linked to." />
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-gray-50 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <Landmark className="h-4 w-4 text-gray-400" />
              <h3 className="text-sm font-semibold text-gray-900">Linked GSTIN</h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" /> Connected
            </span>
          </div>
          <div className="divide-y divide-gray-50">
            <Row icon={Briefcase} label="Legal name" value={demoLegalName} />
            <Row icon={Landmark} label="GSTIN" value={demoGstin} />
          </div>
        </Card>
      </Reveal>

      {/* Live-demo note in place of the session / danger-zone actions */}
      <Reveal delay={240} className="mt-6">
        <GradientPanel tone="blue" icon={Sparkles}>
          <p className="text-base font-semibold text-gray-900">You&apos;re viewing a live demo</p>
          <p className="mt-1 max-w-md text-sm leading-relaxed text-gray-600">
            This is sample data for <strong>{demoLegalName}</strong>. Sign in to Reakon to manage your own
            profile, connect your GST account, and control your session.
          </p>
        </GradientPanel>
      </Reveal>
    </div>
  )
}
