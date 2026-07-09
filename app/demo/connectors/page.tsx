// Demo · Connectors — mirrors ConnectorsSection using the shared UI kit.
import { ShieldCheck, Landmark, MessageCircle, Plug } from "lucide-react"
import { demoGstin, demoLegalName } from "@/lib/demo/data"
import { Reveal, Card, SectionHead, GradientPanel, Pill } from "../../dashboard/_components/ui"

export const metadata = { title: "Connectors (Demo)" }

export default function DemoConnectorsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
      <Reveal>
        <h1 className="mb-1 text-2xl font-semibold text-gray-900">Connectors</h1>
        <p className="mb-6 text-sm text-gray-500">
          Connect external accounts to unlock full ITC protection and reconciliation.
        </p>
      </Reveal>

      {/* GST — connected hero */}
      <Reveal delay={60}>
        <GradientPanel tone="emerald" icon={Landmark} className="mb-4">
          <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">GST Portal</p>
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
              </div>
              <h2 className="mt-1 text-xl font-semibold text-gray-900">Connected</h2>
              <p className="mt-1 font-mono text-sm text-gray-500">{demoGstin} · {demoLegalName}</p>
              <p className="mt-1.5 text-sm text-gray-600">12 months synced · reading GSTR-2A / 2B daily.</p>
            </div>
            <div className="flex-shrink-0">
              <Pill href="/demo/connectors" tone="emerald">Manage</Pill>
            </div>
          </div>
        </GradientPanel>
      </Reveal>

      {/* WhatsApp — connected */}
      <Reveal delay={120}>
        <GradientPanel tone="emerald" icon={MessageCircle} className="mb-6">
          <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">WhatsApp</p>
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
              </div>
              <h2 className="mt-1 text-xl font-semibold text-gray-900">Connected</h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-gray-600">
                Forward any bill — Reakon reads it and posts the ITC verdict back instantly.
              </p>
            </div>
            <div className="flex-shrink-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" /> Active
              </span>
            </div>
          </div>
        </GradientPanel>
      </Reveal>

      <Reveal delay={180}>
        <SectionHead title="How it works" subtitle="Two connectors, full protection." />
        <Card className="overflow-hidden">
          <div className="divide-y divide-gray-50">
            {[
              { icon: Landmark, label: "GST Portal", detail: "Reads your GSTR-2A / 2B automatically every day so your ITC picture is always current." },
              { icon: MessageCircle, label: "WhatsApp", detail: "Forward a bill photo — we extract it, match it to your 2B, and tell you if the credit is safe to claim." },
              { icon: Plug, label: "More coming", detail: "ERP and accounting integrations are on the roadmap. Connect once, stay protected." },
            ].map(({ icon: Icon, label, detail }) => (
              <div key={label} className="flex items-start gap-4 px-5 py-4">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-gray-50 ring-1 ring-gray-100">
                  <Icon className="h-4 w-4 text-gray-500" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">{label}</p>
                  <p className="mt-0.5 text-sm text-gray-500">{detail}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </Reveal>

      <Reveal delay={240} className="mt-4">
        <p className="flex items-center gap-1.5 text-xs text-gray-400">
          <span className="relative flex h-2 w-2">
            <span className="pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          This is a live demo with sample data.
        </p>
      </Reveal>
    </div>
  )
}
