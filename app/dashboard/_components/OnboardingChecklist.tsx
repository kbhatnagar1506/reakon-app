// New-user onboarding checklist. Shows on the Overview until the two core setup
// steps are done: (1) connect GST, (2) forward the first bill on WhatsApp.
// Once both are complete this component is not rendered (the real verdict takes over).

import Link from "next/link"
import { Plug, MessageCircle, ShieldCheck, Check, ArrowRight } from "lucide-react"
import { Reveal } from "./ui"

interface Step {
  key: string
  done: boolean
  icon: typeof Plug
  title: string
  body: string
  cta?: { label: string; href: string; external?: boolean }
}

export default function OnboardingChecklist({
  gstConnected,
  billsCaptured,
  waNumber,
  userName,
}: {
  gstConnected: boolean
  billsCaptured: number
  waNumber: string | null
  userName?: string | null
}) {
  const hasBill = billsCaptured > 0
  const waLink = waNumber
    ? `https://wa.me/${waNumber.replace(/[^\d]/g, "")}?text=${encodeURIComponent("Hi Reakon — here's my first bill")}`
    : null

  const steps: Step[] = [
    {
      key: "gst",
      done: gstConnected,
      icon: Plug,
      title: "Connect your GST account",
      body: "So Reakon can read your GSTR-2A / 2B and confirm which credit has actually landed.",
      cta: gstConnected ? undefined : { label: "Connect now", href: "/dashboard/connectors" },
    },
    {
      key: "bill",
      done: hasBill,
      icon: MessageCircle,
      title: "Forward your first bill on WhatsApp",
      body: "Send a photo or PDF of any purchase invoice. Reakon reads it and tells you what's claimable in seconds.",
      cta: hasBill || !waLink ? undefined : { label: "Open WhatsApp", href: waLink, external: true },
    },
    {
      key: "protected",
      done: gstConnected && hasBill,
      icon: ShieldCheck,
      title: "You're protected",
      body: "From here, every bill you forward is matched to your 2B automatically. We flag what needs you.",
    },
  ]

  const doneCount = steps.filter((s) => s.done).length
  const pct = Math.round((doneCount / steps.length) * 100)

  return (
    <Reveal>
      <div
        className="mb-6 overflow-hidden rounded-2xl border border-gray-200 bg-white"
        style={{ boxShadow: "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)" }}
      >
        {/* Header */}
        <div className="border-b border-gray-100 bg-gradient-to-br from-emerald-50/60 to-white px-5 py-4 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-gray-900">
                {userName ? `Welcome, ${userName.split(" ")[0]}` : "Welcome to Reakon"} 👋
              </h2>
              <p className="mt-0.5 text-sm text-gray-500">
                Two quick steps and your Input Tax Credit is on autopilot.
              </p>
            </div>
            <div className="flex-shrink-0 text-right">
              <div className="text-lg font-semibold text-emerald-600">{doneCount}/{steps.length}</div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-gray-400">done</div>
            </div>
          </div>
          {/* Progress bar */}
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Steps */}
        <ol className="divide-y divide-gray-100">
          {steps.map((s, i) => {
            const Icon = s.icon
            return (
              <li key={s.key} className="flex items-start gap-4 px-5 py-4 sm:px-6">
                <div
                  className={`mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full ${
                    s.done ? "bg-emerald-100" : "bg-gray-100"
                  }`}
                >
                  {s.done
                    ? <Check className="h-5 w-5 text-emerald-600" />
                    : <Icon className="h-5 w-5 text-gray-400" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-semibold ${s.done ? "text-gray-400 line-through" : "text-gray-900"}`}>
                    <span className="mr-1.5 text-gray-300">{i + 1}.</span>{s.title}
                  </p>
                  {!s.done && <p className="mt-0.5 text-sm leading-relaxed text-gray-500">{s.body}</p>}
                </div>
                {s.cta && (
                  s.cta.external ? (
                    <a
                      href={s.cta.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-0.5 inline-flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
                    >
                      {s.cta.label} <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <Link
                      href={s.cta.href}
                      className="mt-0.5 inline-flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-black px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800"
                    >
                      {s.cta.label} <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </Reveal>
  )
}
