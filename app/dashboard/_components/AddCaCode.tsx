"use client"

// Owner-side attribution: the business owner enters their CA's referral code to link
// their account (and the 20% incentive) to that CA. POSTs /api/ca/link.

import { useState } from "react"
import { Gift, Check, X, Loader2 } from "lucide-react"

export default function AddCaCode({ initialCa }: { initialCa: { firm: string; code: string } | null }) {
  const [linked, setLinked] = useState(initialCa)
  const [editing, setEditing] = useState(false)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit() {
    const c = code.trim().toUpperCase()
    if (!c) { setError("Enter your CA's referral code."); return }
    setBusy(true); setError("")
    try {
      const res = await fetch("/api/ca/link", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: c }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error || "Couldn't link."); return }
      setLinked({ firm: data.caFirm || "your CA", code: c })
      setEditing(false); setCode("")
    } catch {
      setError("Something went wrong. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  if (linked && !editing) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Gift className="h-4 w-4 flex-shrink-0 text-emerald-600" />
          <div className="leading-tight">
            <p className="text-sm font-medium text-emerald-900">Linked to {linked.firm}</p>
            <p className="font-mono text-xs text-emerald-700/70">{linked.code}</p>
          </div>
        </div>
        <button onClick={() => { setEditing(true); setError("") }} className="text-xs font-medium text-emerald-700 underline hover:opacity-70">Change</button>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-2 flex items-center gap-2">
        <Gift className="h-4 w-4 text-gray-500" />
        <p className="text-sm font-medium text-gray-900">Link your CA</p>
      </div>
      <p className="mb-3 text-xs text-gray-500">Have a chartered accountant on Reakon? Enter their referral code so they can watch your GST for you.</p>
      <div className="flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="RKN-CA-XXXXX"
          className="h-10 flex-1 rounded-lg border border-gray-200 bg-white px-3 font-mono text-sm outline-none focus:border-black"
        />
        <button onClick={submit} disabled={busy} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-gray-900 px-4 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Link
        </button>
        {editing && (
          <button onClick={() => { setEditing(false); setError("") }} className="inline-flex h-10 items-center rounded-lg border border-gray-200 px-3 text-gray-500 hover:bg-gray-50"><X className="h-4 w-4" /></button>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
    </div>
  )
}
