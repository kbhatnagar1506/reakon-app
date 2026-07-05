"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import {
  Loader2, AlertTriangle, CheckCircle2, ArrowLeft,
  Shield, Zap, BarChart3, ChevronDown, ChevronUp, RefreshCcw,
  Building2
} from "lucide-react"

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

function fmtTime(iso: string | null): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  })
}

// ── Value props shown on the landing card ──────────────────────────────────
const VALUE_PROPS = [
  {
    icon: Shield,
    title: "ITC protected automatically",
    desc: "Every bill you send is checked for blocked credits under Section 17(5) before you file.",
  },
  {
    icon: BarChart3,
    title: "2B reconciliation, live",
    desc: "Reakon reads your GSTR-2B the day it drops and flags every mismatch.",
  },
  {
    icon: Zap,
    title: "Vendor alerts on WhatsApp",
    desc: "Get notified the moment a vendor files — so you can claim on time.",
  },
]

// ── Step progress indicator ────────────────────────────────────────────────
function StepBar({ current }: { current: 1 | 2 }) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-6">
      {[1, 2].map((n) => {
        const done = n < current
        const active = n === current
        return (
          <div key={n} className="flex items-center gap-2">
            <div
              className={`w-6 h-6 flex-shrink-0 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${
                done
                  ? "bg-black text-white"
                  : active
                  ? "border-2 border-black text-black"
                  : "border-2 border-gray-200 text-gray-300"
              }`}
            >
              {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : n}
            </div>
            <span className={`text-xs font-medium ${active ? "text-gray-900" : done ? "text-gray-400" : "text-gray-300"}`}>
              {n === 1 ? "Enter credentials" : "Verify OTP"}
            </span>
            {n < 2 && (
              <div className={`hidden sm:block w-8 h-px mx-1 ${done ? "bg-black" : "bg-gray-200"}`} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── How-to-enable instructions (collapsible) ────────────────────────────────
function ApiAccessGuide() {
  const [open, setOpen] = useState(false)
  return (
    <div className="border border-gray-100 rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
      >
        <span>How to enable API access on the GST portal</span>
        {open ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 border-t border-gray-100 bg-gray-50">
          <ol className="space-y-3 text-sm text-gray-600">
            {[
              <>Log in at <span className="font-mono text-gray-900">gst.gov.in</span> with your credentials.</>,
              <>Go to <span className="font-medium text-gray-900">My Profile → Manage API Access</span>.</>,
              <>Set access to <span className="font-medium text-gray-900">Yes</span> and duration to <span className="font-medium text-gray-900">30 days</span>.</>,
              <>Select GSP: <span className="font-medium text-gray-900">BVM IT Consulting Services India Private Limited</span>.</>,
              <>Save and come back here.</>,
            ].map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-black text-white text-[10px] font-bold flex items-center justify-center mt-0.5">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

// ── Main component ──────────────────────────────────────────────────────────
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
      /* leave conn null */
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
      <div className="flex items-center gap-2 text-sm text-gray-400 py-16">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading…
      </div>
    )
  }

  const status = conn?.status ?? "none"
  const isConnected = status === "active"
  const needsReconnect = status === "expired"

  // ── Error banner ─────────────────────────────────────────────────────────
  const ErrorBanner = error ? (
    <div className="flex items-start gap-2.5 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-5">
      <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
      <span>{error}</span>
    </div>
  ) : null

  // ── CONNECTED ─────────────────────────────────────────────────────────────
  if (step === "status" && isConnected) {
    return (
      <div className="max-w-lg">
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          {/* Top accent */}
          <div className="h-1 bg-gradient-to-r from-black via-gray-700 to-gray-400" />

          <div className="p-6">
            {/* Integration header */}
            <div className="flex items-center gap-4 mb-6">
              <div className="relative flex-shrink-0">
                <div className="w-12 h-12 rounded-xl bg-white border border-gray-100 flex items-center justify-center overflow-hidden">
                  <Image src="/gst-logo.png" alt="GST" width={40} height={40} className="object-contain" />
                </div>
                <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center">
                  <CheckCircle2 className="w-3 h-3 text-white" />
                </div>
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-gray-900">GST Portal</p>
                <p className="truncate text-sm text-gray-500">Connected via WhiteBooks (GSP)</p>
              </div>
              <span className="ml-auto flex-shrink-0 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                Active
              </span>
            </div>

            {ErrorBanner}

            {/* Data rows */}
            <div className="space-y-1 mb-5">
              <DataRow label="GSTIN" value={conn?.gstin ?? "—"} mono />
              {conn?.legalName && <DataRow label="Legal name" value={conn.legalName} />}
              <DataRow label="Session valid until" value={fmtTime(conn?.tokenExpiresAt ?? null)} />
            </div>

            {/* Auto-renew note */}
            <div className="flex items-center gap-2 text-xs text-gray-400 bg-gray-50 rounded-xl px-4 py-3 mb-5">
              <RefreshCcw className="w-3.5 h-3.5 flex-shrink-0" />
              Sessions are renewed automatically. You'll only need to re-enter an OTP if the session fully lapses.
            </div>

            <button
              onClick={handleDisconnect}
              disabled={submitting}
              className="text-sm font-medium text-red-500 hover:text-red-600 disabled:opacity-50 cursor-pointer transition-colors"
            >
              {submitting ? "Working…" : "Disconnect"}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── LANDING (not connected / expired) ────────────────────────────────────
  if (step === "status") {
    return (
      <div className="max-w-lg">
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          {/* Integration bar */}
          <div className="flex items-center gap-3 px-6 py-5 border-b border-gray-100">
            <div className="w-10 h-10 rounded-xl bg-white border border-gray-100 flex items-center justify-center flex-shrink-0 overflow-hidden">
              <Image src="/gst-logo.png" alt="GST" width={34} height={34} className="object-contain" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-gray-900 text-sm">GST Portal</p>
              <p className="truncate text-xs text-gray-500">GSTR-2A / 2B via WhiteBooks (GSP)</p>
            </div>
            <span className={`flex-shrink-0 text-xs font-medium px-2.5 py-1 rounded-full border ${
              needsReconnect
                ? "bg-orange-50 text-orange-600 border-orange-200"
                : "bg-gray-100 text-gray-500 border-gray-200"
            }`}>
              {needsReconnect ? "Session expired" : "Not connected"}
            </span>
          </div>

          <div className="px-6 py-5">
            {ErrorBanner}

            {needsReconnect ? (
              <p className="text-sm text-gray-600 mb-5">
                Your GST session expired. Reconnect to resume reading your GSTR-2A / 2B and protecting your ITC.
              </p>
            ) : (
              <>
                {/* Value props */}
                <div className="space-y-4 mb-6">
                  {VALUE_PROPS.map(({ icon: Icon, title, desc }) => (
                    <div key={title} className="flex items-start gap-3.5">
                      <div className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                        <Icon className="w-4 h-4 text-gray-700" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-gray-900">{title}</p>
                        <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Security note */}
            <div className="flex items-start gap-2.5 text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 mb-5">
              <Shield className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-gray-400" />
              <span>
                We never store your GST password. The OTP is sent by the GST portal directly to your registered mobile/email. You can disconnect anytime.
              </span>
            </div>

            <button
              onClick={() => { setError(""); setStep("form") }}
              className="w-full h-12 text-sm font-semibold text-white bg-black rounded-xl hover:opacity-90 transition-opacity cursor-pointer"
            >
              {needsReconnect ? "Reconnect GST account" : "Connect GST account"}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── FORM ──────────────────────────────────────────────────────────────────
  if (step === "form") {
    const gstinValid = gstin.length === 15
    const canSubmit = gstinValid && gstUsername.trim().length > 0 && !submitting

    return (
      <div className="max-w-lg">
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          {/* Header */}
          <div className="flex items-center gap-3 px-6 py-5 border-b border-gray-100">
            <button
              onClick={() => { setStep("status"); setError("") }}
              className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-gray-600" />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-white border border-gray-100 flex items-center justify-center overflow-hidden">
                <Image src="/gst-logo.png" alt="GST" width={26} height={26} className="object-contain" />
              </div>
              <span className="font-semibold text-gray-900 text-sm">Connect GST Portal</span>
            </div>
          </div>

          <div className="px-6 py-5">
            <StepBar current={1} />

            {ErrorBanner}

            {/* GSTIN */}
            <div className="space-y-1.5 mb-4">
              <label className="text-sm font-medium text-gray-800">GSTIN</label>
              <div className="relative">
                <input
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase().replace(/\s/g, ""))}
                  maxLength={15}
                  placeholder="27AAAAA0000A1Z5"
                  className={`w-full h-12 px-4 border rounded-xl focus:outline-none text-sm font-mono tracking-widest transition-colors ${
                    gstin.length > 0 && !gstinValid
                      ? "border-red-300 focus:border-red-400 bg-red-50"
                      : gstinValid
                      ? "border-emerald-300 focus:border-emerald-400"
                      : "border-gray-200 focus:border-black"
                  }`}
                />
                {gstinValid && (
                  <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-500" />
                )}
              </div>
              {gstin.length > 0 && !gstinValid && (
                <p className="text-xs text-red-500">GSTIN must be 15 characters</p>
              )}
            </div>

            {/* Username */}
            <div className="space-y-1.5 mb-5">
              <label className="text-sm font-medium text-gray-800">GST portal username</label>
              <input
                value={gstUsername}
                onChange={(e) => setGstUsername(e.target.value)}
                placeholder="Your gst.gov.in login username"
                className="w-full h-12 px-4 border border-gray-200 rounded-xl focus:border-black focus:outline-none text-sm transition-colors"
              />
            </div>

            {/* Collapsible how-to */}
            <div className="mb-5">
              <ApiAccessGuide />
            </div>

            <button
              onClick={handleStart}
              disabled={!canSubmit}
              className="w-full h-12 text-sm font-semibold text-white bg-black rounded-xl hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting ? "Sending OTP…" : "Send OTP"}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── OTP ───────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-lg">
      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-3 px-6 py-5 border-b border-gray-100">
          <button
            onClick={() => { setStep("form"); setError("") }}
            className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-gray-600" />
          </button>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white border border-gray-100 flex items-center justify-center overflow-hidden">
              <Image src="/gst-logo.png" alt="GST" width={26} height={26} className="object-contain" />
            </div>
            <span className="font-semibold text-gray-900 text-sm">Connect GST Portal</span>
          </div>
        </div>

        <div className="px-6 py-5">
          <StepBar current={2} />

          {ErrorBanner}

          {/* OTP prompt */}
          <div className="text-center mb-6">
            {pendingLegalName && (
              <div className="inline-flex items-center gap-2 bg-gray-100 rounded-full px-3 py-1.5 mb-4">
                <Building2 className="w-3.5 h-3.5 text-gray-500" />
                <span className="text-xs font-medium text-gray-700">{pendingLegalName}</span>
              </div>
            )}
            <p className="text-sm text-gray-600">
              The GST portal sent a 6-digit OTP to the mobile/email registered for this GSTIN.
            </p>
          </div>

          {/* OTP input */}
          <div className="mb-2">
            <input
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              maxLength={8}
              inputMode="numeric"
              placeholder="— — — — — —"
              className="w-full h-16 px-4 border-2 border-gray-200 rounded-xl focus:border-black focus:outline-none text-2xl text-center tracking-[0.6em] font-mono transition-colors"
            />
          </div>
          <div className="flex justify-end mb-6">
            <button
              onClick={handleStart}
              disabled={submitting}
              className="text-xs text-gray-400 hover:text-gray-700 disabled:opacity-50 cursor-pointer transition-colors"
            >
              Resend OTP
            </button>
          </div>

          <button
            onClick={handleVerify}
            disabled={submitting || otp.length < 4}
            className="w-full h-12 text-sm font-semibold text-white bg-black rounded-xl hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity cursor-pointer inline-flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {submitting ? "Connecting…" : "Verify & Connect"}
          </button>

          <div className="flex items-center gap-2 text-xs text-gray-400 justify-center mt-4">
            <Shield className="w-3 h-3" />
            OTP is entered directly here — we never see your GST password
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Data row helper ──────────────────────────────────────────────────────────
function DataRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 px-4 py-3 bg-gray-50 rounded-xl sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <span className="flex-shrink-0 text-xs font-medium text-gray-400 uppercase tracking-wide">{label}</span>
      <span className={`min-w-0 break-words text-sm font-semibold text-gray-900 sm:text-right ${mono ? "font-mono" : ""}`}>{value}</span>
    </div>
  )
}
