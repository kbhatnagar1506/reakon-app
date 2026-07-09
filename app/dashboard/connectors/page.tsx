export const runtime = "nodejs"

import { Plug, ShieldCheck, BarChart3, Zap } from "lucide-react"
import ConnectorsSection from "../ConnectorsSection"
import { Reveal, GradientPanel } from "../_components/ui"

const PERKS = [
  { icon: ShieldCheck, label: "ITC protected under §17(5)" },
  { icon: BarChart3, label: "Live 2B reconciliation" },
  { icon: Zap, label: "Vendor alerts on WhatsApp" },
]

export const metadata = { title: "Connectors" }

export default function ConnectorsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
      {/* Page title */}
      <Reveal>
        <h1 className="mb-1 text-2xl font-semibold text-gray-900">Connectors</h1>
        <p className="mb-6 text-sm text-gray-500">
          Connect external accounts to unlock full ITC protection and reconciliation.
        </p>
      </Reveal>

      {/* Hero — what connecting unlocks */}
      <Reveal delay={60}>
        <GradientPanel tone="blue" icon={Plug} className="mb-6">
          <span className="sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-gray-900">Connect your GST account</h2>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-gray-600">
            One secure link lets Reakon read your GSTR-2A / 2B and watch every credit for you.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {PERKS.map(({ icon: Icon, label }) => (
              <span
                key={label}
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-white/70 px-3 py-1 text-xs font-medium text-blue-700"
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </span>
            ))}
          </div>
        </GradientPanel>
      </Reveal>

      {/* Connect / OTP flow — logic owned by ConnectorsSection, untouched */}
      <Reveal delay={120}>
        <ConnectorsSection />
      </Reveal>
    </div>
  )
}
