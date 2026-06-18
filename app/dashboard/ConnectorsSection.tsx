"use client"

import { useEffect, useState } from "react"
import { Plug, ShieldCheck, Loader2, AlertTriangle, CheckCircle2, ArrowLeft, Clock } from "lucide-react"

type ConnStatus = "none" | "pending_otp" | "active" | "expired" | "revoked"

interface ConnectionView {
  status: ConnStatus
  gstin: string | null
  legalName: string | null
  live: boolean
  tokenExpiresAt: string | null
  sessionStartedAt: string | null
}

type Step = "status" | "form" | "otp"

const STATUS_META: Record<ConnStatus, { label: string; cls: string }> = {
  active:      { label: "Connected",      cls: "bg-green-50 text-green-700 border-green-200" },
  pending_otp: { label: "Awaiting OTP",   cls: "bg-amber-50 text-amber-700 border-amber-200" },
  expired:     { label: "Session expired", cls: "bg-orange-50 text-orange-700 border-orange-200" },
  revoked:     { label: "Disconnected",   cls: "bg-gray-100 text-gray-600 border-gray-200" },
  none:        { label: "Not connected",  cls: "bg-gray-100 text-gray-600 border-gray-200" },
}

function fmtTime(iso: string | null): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

export default function ConnectorsSection() {
  const [conn, setConn] = useState<ConnectionView | null>(null)
  const [loading, setLoading] = useState(true)
  const [step, setStep] = useState<Step>("status")

  const [gstin, setGstin] = useState("")
  const [gstUsername, setGstUsername] = useState("")
  const [otp, setOtp] = useState("")
  const [pendingLegalName, setPendingLegalName] = useState<string | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")

  async function loadStatus() {
    try {
      const res = await fetch("/api/gst/status")
      const data = await res.json()
      if (res.ok) {
        setConn(data.connection)
        if (data.connection?.status === "pending_otp") setStep("otp")
      }
    } catch {
      /* leave conn null; card shows not-connected */
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadStatus() }, [])

  async function handleStart() {
    setSubmitting(true)
    setError("")
    try {
      const res = await fetch("/api/gst/connect/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gstin: gstin.trim().toUpperCase(), gstUsername: gstUsername.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Could not start the connection.")
      setPendingLegalName(data.legalName ?? null)
      setOtp("")
      setStep("otp")
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setSubmitting(false)
    }
  }

  async function handleVerify() {
    setSubmitting(true)
    setError("")
    try {
      const res = await fetch("/api/gst/connect/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: otp.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Verification failed.")
      setConn(data.connection)
      setStep("status")
      setGstin(""); setGstUsername(""); setOtp("")
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDisconnect() {
    if (!confirm("Disconnect your GST account? Reakon will stop reading your GSTR-2A/2B until you reconnect.")) return
    setSubmitting(true)
    setError("")
    try {
      const res = await fetch("/api/gst/disconnect", { method: "POST" })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || "Could not disconnect.")
      }
      await loadStatus()
      setStep("status")
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-gray-400 py-10">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading connectors…
      </div>
    )
  }

  const status = conn?.status ?? "none"
  const meta = STATUS_META[status]
  const isConnected = status === "active"
  const needsReconnect = status === "expired"

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      {/* Card header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-black flex items-center justify-center flex-shrink-0">
            <Plug className="w-5 h-5 text-white" />
          </div>
          <div>
            <p className="font-semibold text-gray-900 text-sm">GST Portal</p>
            <p className="text-xs text-gray-500">GSTR-2A / 2B via WhiteBooks (GSP)</p>
          </div>
        </div>
        <span className={`text-xs font-medium px-2.5 py-1 rounded-full border ${meta.cls}`}>{meta.label}</span>
      </div>

      <div className="px-5 py-5">
        {error && (
          <div className="flex items-start gap-2 text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-4">
            <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* CONNECTED */}
        {step === "status" && isConnected && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm text-green-700">
              <CheckCircle2 className="w-4 h-4" />
              <span>Your GST account is connected.</span>
            </div>
            <dl className="text-sm divide-y divide-gray-100 border border-gray-100 rounded-lg">
              <Row label="GSTIN" value={conn?.gstin ?? "—"} mono />
              {conn?.legalName && <Row label="Legal name" value={conn.legalName} />}
              <Row label="Session active until" value={fmtTime(conn?.tokenExpiresAt ?? null)} />
            </dl>
            <p className="text-xs text-gray-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              We keep this session alive automatically and only ask for a new OTP if it fully lapses.
            </p>
            <button
              onClick={handleDisconnect}
              disabled={submitting}
              className="text-sm font-medium text-red-600 hover:text-red-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Working…" : "Disconnect"}
            </button>
          </div>
        )}

        {/* NOT CONNECTED / EXPIRED — intro + connect button */}
        {step === "status" && !isConnected && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600 leading-relaxed">
              {needsReconnect
                ? "Your GST session expired. Reconnect to resume reading your GSTR-2A / 2B."
                : "Connect your GST account to let Reakon read your GSTR-2A / 2B and protect your Input Tax Credit."}
            </p>
            <div className="flex items-start gap-2 text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-lg px-3 py-2.5">
              <ShieldCheck className="w-4 h-4 mt-0.5 flex-shrink-0 text-gray-400" />
              <span>
                We never see your GST password. An OTP is sent by the GST portal to your registered mobile/email; you
                enter it here. You can disconnect anytime.
              </span>
            </div>
            <button
              onClick={() => { setError(""); setStep("form") }}
              className="h-11 px-5 text-sm font-medium text-white bg-black rounded-lg hover:opacity-90 cursor-pointer"
            >
              {needsReconnect ? "Reconnect GST account" : "Connect GST account"}
            </button>
          </div>
        )}

        {/* FORM — GSTIN + username */}
        {step === "form" && (
          <div className="space-y-4">
            <button onClick={() => { setStep("status"); setError("") }} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 cursor-pointer">
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-700">GSTIN</label>
              <input
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase().replace(/\s/g, ""))}
                maxLength={15}
                placeholder="27AAAAA0000A1Z5"
                className="w-full h-12 px-3 border border-gray-200 rounded-lg focus:border-black focus:outline-none text-sm font-mono tracking-wide"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-700">GST portal username</label>
              <input
                value={gstUsername}
                onChange={(e) => setGstUsername(e.target.value)}
                placeholder="Your gst.gov.in login username"
                className="w-full h-12 px-3 border border-gray-200 rounded-lg focus:border-black focus:outline-none text-sm"
              />
              <p className="text-xs text-gray-400">
                The username you use to log in at gst.gov.in. First enable API access there: My Profile → Manage API
                Access → Yes (set duration to 30 days), and select GSP <span className="font-medium">BVM IT Consulting Services India Private Limited</span>.
              </p>
            </div>
            <button
              onClick={handleStart}
              disabled={submitting || gstin.length !== 15 || !gstUsername.trim()}
              className="h-11 px-5 text-sm font-medium text-white bg-black rounded-lg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-2"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting ? "Sending OTP…" : "Send OTP"}
            </button>
          </div>
        )}

        {/* OTP */}
        {step === "otp" && (
          <div className="space-y-4">
            <button onClick={() => { setStep("form"); setError("") }} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 cursor-pointer">
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <p className="text-sm text-gray-600">
              The GST portal sent a 6-digit OTP to the mobile/email registered for
              {pendingLegalName ? <> <span className="font-medium">{pendingLegalName}</span></> : " this GSTIN"}. Enter it
              to finish connecting.
            </p>
            <input
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              maxLength={8}
              inputMode="numeric"
              placeholder="• • • • • •"
              className="w-full h-12 px-3 border border-gray-200 rounded-lg focus:border-black focus:outline-none text-base text-center tracking-[0.4em]"
            />
            <div className="flex items-center gap-3">
              <button
                onClick={handleVerify}
                disabled={submitting || otp.length < 4}
                className="h-11 px-5 text-sm font-medium text-white bg-black rounded-lg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? "Connecting…" : "Verify & Connect"}
              </button>
              <button onClick={handleStart} disabled={submitting} className="text-sm text-gray-500 hover:text-gray-900 disabled:opacity-50 cursor-pointer">
                Resend OTP
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between items-center px-3.5 py-2.5">
      <span className="text-gray-500">{label}</span>
      <span className={`font-medium text-gray-900 ${mono ? "font-mono text-xs" : ""}`}>{value}</span>
    </div>
  )
}
