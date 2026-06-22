// Demo · Connectors — static "connected" state (the real page is the live OAuth flow)
import { CheckCircle2, Landmark, MessageCircle } from "lucide-react"
import { demoGstin, demoLegalName } from "@/lib/demo/data"

export default function DemoConnectorsPage() {
  return (
    <div className="p-8 max-w-2xl">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Connectors</h1>
        <p className="text-sm text-gray-500 mt-1">
          Connect external accounts to unlock full ITC protection and reconciliation.
        </p>
      </div>

      <div className="space-y-3">
        {/* GST — connected */}
        <div className="rounded-2xl border border-gray-100 bg-white shadow-sm px-5 py-4 flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center flex-shrink-0">
            <Landmark className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-gray-900">GST Portal</p>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                <CheckCircle2 className="w-3 h-3" /> Connected
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5 font-mono">{demoGstin} · {demoLegalName}</p>
          </div>
          <p className="text-xs text-gray-400 flex-shrink-0">12 months synced</p>
        </div>

        {/* WhatsApp — connected */}
        <div className="rounded-2xl border border-gray-100 bg-white shadow-sm px-5 py-4 flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center flex-shrink-0">
            <MessageCircle className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-gray-900">WhatsApp</p>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                <CheckCircle2 className="w-3 h-3" /> Connected
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5">Forward any bill — Reakon reads it and posts the ITC verdict back.</p>
          </div>
        </div>
      </div>

      <p className="mt-6 text-xs text-gray-400 flex items-center gap-1.5">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        This is a live demo with sample data.
      </p>
    </div>
  )
}
