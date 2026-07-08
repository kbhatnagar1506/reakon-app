"use client"

// Danger zone — self-service account deletion. Two steps (reveal → confirm by
// re-typing the registered WhatsApp number) so it can't be triggered by accident.

import { useState } from "react"
import { Trash2, AlertTriangle, Loader2 } from "lucide-react"

export default function DeleteAccount() {
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function confirmDelete() {
    if (phone.replace(/\D/g, "").length !== 10) { setError("Enter your registered 10-digit WhatsApp number."); return }
    setBusy(true); setError("")
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmPhone: phone }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || "Couldn't delete the account."); return }
      // Deleted + logged out — leave the app.
      window.location.href = "/"
    } catch {
      setError("Something went wrong. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-2xl border border-red-200 bg-red-50/40 p-5">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-red-900">Delete account</p>
          <p className="mt-1 text-sm text-red-800/80">
            Permanently deletes your Reakon account and erases everything — your bills and documents, GST
            connection, reconciliation, and all history. This can't be undone.
          </p>

          {!open ? (
            <button
              onClick={() => { setOpen(true); setError("") }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete my account
            </button>
          ) : (
            <div className="mt-3 space-y-2.5 rounded-xl border border-red-200 bg-white p-3.5">
              <p className="text-sm text-gray-700">Type your registered WhatsApp number to confirm.</p>
              <div className="flex h-11 max-w-xs rounded-lg border border-gray-200 overflow-hidden focus-within:border-red-500">
                <div className="flex items-center px-3 bg-gray-50 border-r border-gray-200 text-sm font-medium text-gray-600 select-none">+91</div>
                <input
                  type="tel" inputMode="numeric" maxLength={10} placeholder="98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                  onKeyDown={(e) => e.key === "Enter" && confirmDelete()}
                  className="h-full flex-1 px-3 text-sm outline-none"
                />
              </div>
              {error && <p className="text-sm text-red-600">{error}</p>}
              <div className="flex gap-2 pt-1">
                <button onClick={confirmDelete} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Permanently delete everything
                </button>
                <button onClick={() => { setOpen(false); setPhone(""); setError("") }} className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">Cancel</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
