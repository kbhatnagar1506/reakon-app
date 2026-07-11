"use client"

import { useEffect, useState } from "react"
import type { ReactNode } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ArrowLeft, Building2, Briefcase, Mail, Phone, Eye, EyeOff } from "lucide-react"
import Turnstile from "@/app/_components/Turnstile"

const TURNSTILE_ENABLED = !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

type View = "login" | "login-mfa" | "pilot-gate" | "credentials" | "role-select" | "ca-contact" | "phone-otp"
type LoginMode = "email" | "phone"

export default function LoginPage() {
  const router = useRouter()
  const [currentView, setCurrentView] = useState<View>("login")
  // Set when the user landed here from an inactivity auto-logout (?timeout=1). Read from
  // the URL in an effect (not useSearchParams) to avoid a Suspense boundary requirement.
  const [idleSignedOut, setIdleSignedOut] = useState(false)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("timeout") === "1") setIdleSignedOut(true)
  }, [])

  // ── Login state ─────────────────────────────────────────
  const [loginMode, setLoginMode] = useState<LoginMode>("email")
  const [loginEmail, setLoginEmail] = useState("")
  const [loginPassword, setLoginPassword] = useState("")
  const [loginPhone, setLoginPhone] = useState("")
  // One slot, shared by the login-phone and register-phone screens — only one is
  // ever visible at a time, and the widget resets (fresh token) on every screen
  // mount, so there's no cross-flow leakage.
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  // Bumped after every auth submit to force the widget to mint a fresh single-use
  // token — a spent token can't be reused on a retry (see Turnstile resetSignal).
  const [turnstileReset, setTurnstileReset] = useState(0)
  const [showLoginPassword, setShowLoginPassword] = useState(false)
  const [loginLoading, setLoginLoading] = useState(false)
  const [loginError, setLoginError] = useState("")
  const [loginUserId, setLoginUserId] = useState("")
  const [loginPhoneMasked, setLoginPhoneMasked] = useState("")
  const [rememberDevice, setRememberDevice] = useState(false)

  // ── Registration state ──────────────────────────────────
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [role, setRole] = useState<"business_owner" | "ca">("business_owner")
  const [consents, setConsents] = useState({ terms: false, gst: false, whatsapp: false })
  const [credError, setCredError] = useState("")

  // ── OTP state (shared: login phone-OTP + registration) ──
  const [otp, setOtp] = useState("")
  const [otpSent, setOtpSent] = useState(false)
  const [otpLoading, setOtpLoading] = useState(false)
  const [otpError, setOtpError] = useState("")
  const [showLoginLink, setShowLoginLink] = useState(false)
  const [showRegisterLink, setShowRegisterLink] = useState(false)
  // Pilot gate (invite-only signup)
  const [gateLoading, setGateLoading] = useState(false)
  const [gateError, setGateError] = useState("")
  const [gateDenied, setGateDenied] = useState(false)
  const SALES_CAL_URL = "https://cal.com/reakon.in/45min"

  const allConsentsChecked = consents.terms && consents.gst && consents.whatsapp

  // ── Email login ─────────────────────────────────────────
  async function handleEmailLogin() {
    setLoginLoading(true)
    setLoginError("")
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword, turnstileToken }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Login failed.")
      if (data.status === "needs_otp") {
        setLoginUserId(data.userId)
        setLoginPhoneMasked(data.phone_masked ?? "")
        setOtp("")
        setOtpError("")
        setCurrentView("login-mfa")
      } else {
        router.push("/dashboard")
      }
    } catch (e: unknown) {
      setLoginError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setLoginLoading(false)
      setTurnstileReset((n) => n + 1)   // spend the token; next attempt gets a fresh one
    }
  }

  // ── Phone OTP login ─────────────────────────────────────
  async function handlePhoneOtpSend() {
    setOtpLoading(true)
    setOtpError("")
    setShowRegisterLink(false)
    try {
      const res = await fetch("/api/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: loginPhone, purpose: "login", turnstileToken }),
      })
      const data = await res.json()
      if (!res.ok) {
        // No account for this number → nudge to sign up instead of a dead-end error.
        if (data.action === "register") setShowRegisterLink(true)
        throw new Error(data.error || "Failed to send OTP.")
      }
      setOtpSent(true)
    } catch (e: unknown) {
      setOtpError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setOtpLoading(false)
      setTurnstileReset((n) => n + 1)   // spend the token; a retry gets a fresh one
    }
  }

  async function handlePhoneOtpVerify() {
    setOtpLoading(true)
    setOtpError("")
    try {
      const res = await fetch("/api/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: loginPhone, code: otp }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Verification failed.")
      router.push("/dashboard")
    } catch (e: unknown) {
      setOtpError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setOtpLoading(false)
    }
  }

  // ── Login MFA (email path) ──────────────────────────────
  async function handleLoginMfa() {
    setOtpLoading(true)
    setOtpError("")
    try {
      const res = await fetch("/api/auth/login/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: loginUserId, code: otp, rememberDevice }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Verification failed.")
      router.push("/dashboard")
    } catch (e: unknown) {
      setOtpError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setOtpLoading(false)
    }
  }

  async function handleLoginMfaResend() {
    setOtpLoading(true)
    setOtpError("")
    try {
      const res = await fetch("/api/auth/login/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: loginUserId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to resend.")
      setOtp("")
    } catch (e: unknown) {
      setOtpError(e instanceof Error ? e.message : "Failed to resend OTP.")
    } finally {
      setOtpLoading(false)
    }
  }

  // ── Pilot gate (invite-only signup) ─────────────────────
  function goToPilotGate() {
    setGateError("")
    setGateDenied(false)
    setOtpError("")
    setShowRegisterLink(false)
    setCurrentView("pilot-gate")
  }

  async function handlePilotGate() {
    setGateError("")
    setGateDenied(false)
    if (!/^\d{10}$/.test(phone)) { setGateError("Enter a valid 10-digit WhatsApp number."); return }
    setGateLoading(true)
    try {
      const res = await fetch("/api/auth/pilot-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      })
      const data = await res.json()
      if (data.approved) setCurrentView("credentials")   // phone carries over, locked
      else setGateDenied(true)
    } catch {
      setGateError("Something went wrong. Please try again.")
    } finally {
      setGateLoading(false)
    }
  }

  // ── Registration ────────────────────────────────────────
  function validateCredentials(): string | null {
    if (!name.trim()) return "Name is required."
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Enter a valid email address."
    if (!/^\d{10}$/.test(phone)) return "Enter a valid 10-digit WhatsApp number."
    if (password.length < 8) return "Password must be at least 8 characters."
    if (password !== confirmPassword) return "Passwords don't match."
    return null
  }

  function goToRoleSelect() {
    const err = validateCredentials()
    if (err) { setCredError(err); return }
    setCredError("")
    setCurrentView("role-select")
  }

  function goToPhoneOtp(selectedRole: "business_owner" | "ca") {
    setRole(selectedRole)
    setOtp("")
    setOtpSent(false)
    setOtpError("")
    setShowLoginLink(false)
    setCurrentView("phone-otp")
  }

  async function handleSendRegistrationOtp() {
    setOtpLoading(true)
    setOtpError("")
    try {
      const res = await fetch("/api/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, purpose: "register", role, turnstileToken }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to send OTP.")
      setOtpSent(true)
    } catch (e: unknown) {
      setOtpError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setOtpLoading(false)
      setTurnstileReset((n) => n + 1)   // spend the token; a retry gets a fresh one
    }
  }

  async function handleVerifyRegistrationOtp() {
    setOtpLoading(true)
    setOtpError("")
    setShowLoginLink(false)
    try {
      const res = await fetch("/api/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code: otp, name, email, password, role, consents }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 409 && data.action === "login") {
          setShowLoginLink(true)
        }
        throw new Error(data.error || "Verification failed.")
      }
      router.push(role === "ca" ? "/ca" : "/dashboard")
    } catch (e: unknown) {
      setOtpError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setOtpLoading(false)
    }
  }

  function switchLoginMode(mode: LoginMode) {
    setLoginMode(mode)
    setLoginError("")
    setOtpError("")
    setOtp("")
    setOtpSent(false)
    // Each mode mounts its own widget → clear the token so the button stays gated
    // until the newly-mounted widget mints a fresh one for this mode.
    setTurnstileToken(null)
  }

  return (
    <div className="min-h-screen flex font-sans">

      {/* Left panel — blue sky with soft clouds (matches the marketing site), black text */}
      <div
        className="hidden lg:flex lg:w-1/2 relative overflow-hidden"
        style={{
          background: `
            radial-gradient(55% 45% at 24% 22%, rgba(255,255,255,0.92), transparent 62%),
            radial-gradient(46% 40% at 80% 30%, rgba(255,255,255,0.78), transparent 60%),
            radial-gradient(52% 46% at 66% 74%, rgba(255,255,255,0.72), transparent 62%),
            radial-gradient(42% 36% at 14% 72%, rgba(255,255,255,0.62), transparent 60%),
            linear-gradient(180deg, #e8f3ff 0%, #cfe4ff 46%, #b6d5fb 100%)
          `,
        }}
      >
        <div className="relative z-10 flex flex-col justify-between w-full px-12 py-12">
          <div>
            <Image src="/reakon-logo-black.png" alt="Reakon" width={220} height={64} className="object-contain" />
          </div>
          <div className="flex-1 flex flex-col justify-center">
            <h2 className="text-5xl font-semibold text-gray-900 mb-6 leading-tight">
              Track it, Claim it, Save it!
            </h2>
            <p className="text-gray-700 text-lg leading-relaxed max-w-md">
              The money-recovery layer for Indian business. Forward a bill on WhatsApp — we reconcile it,
              flag the vendors risking your GST credit, and chase it before it&apos;s gone.
            </p>
          </div>
          <div className="flex justify-between items-center text-gray-500 text-xs">
            <Link href="/terms" className="hover:text-gray-900 transition-colors">Terms and Conditions</Link>
            <span className="text-gray-500">© Reakon Labs Private Limited</span>
            <Link href="/privacy" className="hover:text-gray-900 transition-colors">Privacy Policy</Link>
          </div>
        </div>
      </div>

      {/* Right panel */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-8 bg-white">
        <div className="w-full max-w-md">

          {/* Mobile logo */}
          <div className="lg:hidden text-center mb-8">
            <Image src="/reakon-logo-white.png" alt="Reakon" width={120} height={36} className="object-contain mx-auto invert" />
          </div>

          {/* LOGIN */}
          {currentView === "login" && (
            <div className="space-y-6">
              <div className="space-y-2">
                <h2 className="text-3xl font-semibold text-foreground">Welcome back</h2>
                <p className="text-muted-foreground">Sign in to your Reakon account.</p>
              </div>

              {idleSignedOut && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  You were signed out due to inactivity. Please sign in again to continue.
                </div>
              )}

              {/* Mode tabs */}
              <div className="flex rounded-md border border-gray-200 overflow-hidden">
                <button
                  onClick={() => switchLoginMode("email")}
                  className={`flex-1 py-2.5 text-sm font-medium transition-colors ${loginMode === "email" ? "bg-[#4f6bed] text-white" : "bg-white text-muted-foreground hover:bg-gray-50"}`}
                >
                  Email
                </button>
                <button
                  onClick={() => switchLoginMode("phone")}
                  className={`flex-1 py-2.5 text-sm font-medium transition-colors border-l border-gray-200 ${loginMode === "phone" ? "bg-[#4f6bed] text-white" : "bg-white text-muted-foreground hover:bg-gray-50"}`}
                >
                  WhatsApp OTP
                </button>
              </div>

              {/* Email + Password login */}
              {loginMode === "email" && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="login-email" className="text-sm font-medium text-foreground">Email</Label>
                    <Input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black focus-visible:ring-0 focus-visible:ring-offset-0"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="login-password" className="text-sm font-medium text-foreground">Password</Label>
                    <div className="relative">
                      <Input
                        id="login-password"
                        type={showLoginPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="••••••••"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleEmailLogin()}
                        className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black focus-visible:ring-0 focus-visible:ring-offset-0 pr-11"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword(!showLoginPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      >
                        {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {loginError && <p className="text-sm text-red-500">{loginError}</p>}

                  {TURNSTILE_ENABLED && (
                    <div className="flex justify-center"><Turnstile onToken={setTurnstileToken} resetSignal={turnstileReset} /></div>
                  )}

                  <Button
                    className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-md shadow-none cursor-pointer bg-[#4f6bed] disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={loginLoading || !loginEmail || !loginPassword || (TURNSTILE_ENABLED && !turnstileToken)}
                    onClick={handleEmailLogin}
                  >
                    {loginLoading ? "Signing in…" : "Sign in"}
                  </Button>
                </div>
              )}

              {/* WhatsApp OTP login */}
              {loginMode === "phone" && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="login-phone" className="text-sm font-medium text-foreground">WhatsApp Number</Label>
                    <div className="flex h-12 rounded-lg border border-gray-200 overflow-hidden focus-within:border-black transition-colors">
                      <div className="flex items-center px-4 bg-gray-50 border-r border-gray-200 text-sm font-medium text-foreground select-none">+91</div>
                      <Input
                        id="login-phone"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        placeholder="98765 43210"
                        value={loginPhone}
                        onChange={(e) => setLoginPhone(e.target.value.replace(/\D/g, ""))}
                        disabled={otpSent}
                        className="h-full border-0 rounded-md shadow-none focus:ring-0 bg-white focus-visible:ring-0 focus-visible:ring-offset-0 disabled:bg-gray-50 disabled:text-gray-400"
                      />
                    </div>
                  </div>

                  {otpSent && (
                    <div className="space-y-2">
                      <Label htmlFor="login-phone-otp" className="text-sm font-medium text-foreground">Enter OTP</Label>
                      <Input
                        id="login-phone-otp"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="• • • • • •"
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                        className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black tracking-[0.5em] text-center text-base focus-visible:ring-0 focus-visible:ring-offset-0"
                      />
                    </div>
                  )}

                  {otpError && (
                    <div className="space-y-1">
                      <p className="text-sm text-red-500">{otpError}</p>
                      {showRegisterLink && (
                        <button
                          className="text-sm font-medium text-black underline cursor-pointer hover:opacity-70"
                          onClick={goToPilotGate}
                        >
                          Create an account →
                        </button>
                      )}
                    </div>
                  )}

                  {/* CAPTCHA before we send an OTP (a real WhatsApp message) — not on the
                      verify step, which just checks the code already delivered. */}
                  {!otpSent && TURNSTILE_ENABLED && (
                    <div className="flex justify-center"><Turnstile onToken={setTurnstileToken} resetSignal={turnstileReset} /></div>
                  )}

                  <Button
                    className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-md shadow-none cursor-pointer bg-[#4f6bed] disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={
                      otpLoading ||
                      (!otpSent && loginPhone.length !== 10) ||
                      (!otpSent && TURNSTILE_ENABLED && !turnstileToken) ||
                      (otpSent && otp.length !== 6)
                    }
                    onClick={otpSent ? handlePhoneOtpVerify : handlePhoneOtpSend}
                  >
                    {otpLoading ? "Please wait…" : otpSent ? "Verify OTP" : "Send OTP on WhatsApp"}
                  </Button>

                  {otpSent && (
                    <p className="text-center text-xs text-muted-foreground">
                      Didn't receive it?{" "}
                      <button className="underline cursor-pointer hover:text-foreground transition-colors" onClick={() => { setOtp(""); setOtpSent(false) }}>
                        Resend OTP
                      </button>
                    </p>
                  )}
                </div>
              )}

              <p className="text-center text-sm text-muted-foreground">
                New to Reakon?{" "}
                <Button variant="link" className="p-0 h-auto text-sm font-medium cursor-pointer text-black hover:opacity-70" onClick={goToPilotGate}>
                  Create account
                </Button>
              </p>
            </div>
          )}

          {/* LOGIN MFA (email+password path only) */}
          {currentView === "login-mfa" && (
            <div className="space-y-6">
              <button
                onClick={() => { setCurrentView("login"); setOtp(""); setOtpError("") }}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>

              <div className="space-y-2">
                <h2 className="text-3xl font-semibold text-foreground">Verify your identity</h2>
                <p className="text-muted-foreground">
                  We sent a one-time code to your WhatsApp
                  {loginPhoneMasked ? <> ending in <strong>…{loginPhoneMasked.slice(-4)}</strong></> : ""}.
                </p>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="mfa-otp" className="text-sm font-medium text-foreground">One-time code</Label>
                  <Input
                    id="mfa-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="• • • • • •"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black tracking-[0.5em] text-center text-base focus-visible:ring-0 focus-visible:ring-offset-0"
                  />
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(e) => setRememberDevice(e.target.checked)}
                    className="flex-shrink-0 cursor-pointer accent-black"
                  />
                  <span className="text-sm text-muted-foreground">Remember this device for 30 days</span>
                </label>

                {otpError && <p className="text-sm text-red-500">{otpError}</p>}

                <Button
                  className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-md shadow-none cursor-pointer bg-[#4f6bed] disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={otpLoading || otp.length !== 6}
                  onClick={handleLoginMfa}
                >
                  {otpLoading ? "Verifying…" : "Verify"}
                </Button>

                <p className="text-center text-xs text-muted-foreground">
                  Didn't receive it?{" "}
                  <button
                    className="underline cursor-pointer hover:text-foreground transition-colors disabled:opacity-50"
                    onClick={handleLoginMfaResend}
                    disabled={otpLoading}
                  >
                    Resend code
                  </button>
                </p>
              </div>
            </div>
          )}

          {/* CREDENTIALS — registration step 1 */}
          {/* PILOT GATE — invite-only signup */}
          {currentView === "pilot-gate" && (
            <div className="space-y-5">
              <button
                onClick={() => setCurrentView("login")}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>

              <div className="space-y-1">
                <h2 className="text-3xl font-semibold text-foreground">Create account</h2>
                <p className="text-muted-foreground">Enter your WhatsApp number to get started.</p>
              </div>

              {!gateDenied ? (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="gate-phone" className="text-sm font-medium text-foreground">WhatsApp number</Label>
                    <div className="flex h-12 rounded-lg border border-gray-200 overflow-hidden focus-within:border-black transition-colors">
                      <div className="flex items-center px-4 bg-gray-50 border-r border-gray-200 text-sm font-medium text-foreground select-none">+91</div>
                      <Input
                        id="gate-phone"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        placeholder="98765 43210"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                        onKeyDown={(e) => e.key === "Enter" && handlePilotGate()}
                        className="h-full border-0 rounded-md shadow-none focus:ring-0 bg-white focus-visible:ring-0 focus-visible:ring-offset-0"
                      />
                    </div>
                  </div>

                  {gateError && <p className="text-sm text-red-500">{gateError}</p>}

                  <Button
                    className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-md shadow-none cursor-pointer bg-[#4f6bed] disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={gateLoading || phone.length !== 10}
                    onClick={handlePilotGate}
                  >
                    {gateLoading ? "Checking…" : "Continue"}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4 rounded-lg border border-gray-200 bg-gray-50 p-5">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">Reakon is invite-only right now.</p>
                    <p className="text-sm text-muted-foreground">
                      We're onboarding pilot users by hand. Book a 45-minute call and we'll get you set up.
                    </p>
                  </div>
                  <a href={SALES_CAL_URL} target="_blank" rel="noopener noreferrer" className="block">
                    <Button className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-md shadow-none cursor-pointer bg-[#4f6bed]">
                      Book a call with sales
                    </Button>
                  </a>
                  <button
                    className="text-sm text-muted-foreground underline cursor-pointer hover:text-foreground"
                    onClick={() => { setGateDenied(false); setPhone("") }}
                  >
                    Try a different number
                  </button>
                </div>
              )}

              <p className="text-center text-sm text-muted-foreground">
                Already have an account?{" "}
                <Button variant="link" className="p-0 h-auto text-sm font-medium cursor-pointer text-black hover:opacity-70" onClick={() => setCurrentView("login")}>
                  Sign in
                </Button>
              </p>
            </div>
          )}

          {currentView === "credentials" && (
            <div className="space-y-5">
              <button
                onClick={() => setCurrentView("pilot-gate")}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>

              <div className="space-y-1">
                <h2 className="text-3xl font-semibold text-foreground">Create account</h2>
                <p className="text-muted-foreground">Start protecting your GST credit in minutes.</p>
              </div>

              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="reg-name" className="text-sm font-medium text-foreground">Full name</Label>
                  <Input
                    id="reg-name"
                    type="text"
                    autoComplete="name"
                    placeholder="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black focus-visible:ring-0 focus-visible:ring-offset-0"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg-email" className="text-sm font-medium text-foreground">Email</Label>
                  <Input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black focus-visible:ring-0 focus-visible:ring-offset-0"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg-phone" className="text-sm font-medium text-foreground">WhatsApp number</Label>
                  <div className="flex h-12 rounded-lg border border-gray-200 overflow-hidden bg-gray-50">
                    <div className="flex items-center px-4 bg-gray-100 border-r border-gray-200 text-sm font-medium text-foreground select-none">+91</div>
                    <Input
                      id="reg-phone"
                      type="tel"
                      readOnly
                      value={phone}
                      className="h-full border-0 rounded-md shadow-none bg-gray-50 text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0 cursor-not-allowed"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">Approved for the pilot. To use a different number, go back.</p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg-password" className="text-sm font-medium text-foreground">Password</Label>
                  <div className="relative">
                    <Input
                      id="reg-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="At least 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black focus-visible:ring-0 focus-visible:ring-offset-0 pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg-confirm" className="text-sm font-medium text-foreground">Confirm password</Label>
                  <div className="relative">
                    <Input
                      id="reg-confirm"
                      type={showConfirm ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="Repeat password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && goToRoleSelect()}
                      className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black focus-visible:ring-0 focus-visible:ring-offset-0 pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm(!showConfirm)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {credError && <p className="text-sm text-red-500">{credError}</p>}

                <Button
                  className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-md shadow-none cursor-pointer bg-[#4f6bed]"
                  onClick={goToRoleSelect}
                >
                  Continue
                </Button>
              </div>

              <p className="text-center text-sm text-muted-foreground">
                Already have an account?{" "}
                <Button variant="link" className="p-0 h-auto text-sm font-medium cursor-pointer text-black hover:opacity-70" onClick={() => setCurrentView("login")}>
                  Sign in
                </Button>
              </p>
            </div>
          )}

          {/* ROLE SELECT */}
          {currentView === "role-select" && (
            <div className="space-y-6">
              <button
                onClick={() => setCurrentView("credentials")}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-2 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>

              <div className="space-y-2">
                <h2 className="text-3xl font-semibold text-foreground">Who are you?</h2>
                <p className="text-muted-foreground">Help us set up your account correctly.</p>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2">
                <button
                  onClick={() => goToPhoneOtp("business_owner")}
                  className="group flex flex-col items-center gap-4 border-2 border-gray-200 rounded-2xl p-8 hover:border-black hover:bg-gray-50 transition-all duration-200 cursor-pointer text-center"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gray-100 group-hover:bg-black flex items-center justify-center transition-colors duration-200">
                    <Building2 className="w-7 h-7 text-gray-500 group-hover:text-white transition-colors duration-200" />
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">Business Owner</p>
                    <p className="text-xs text-muted-foreground mt-1">I run a GST-registered business</p>
                  </div>
                </button>

                <button
                  onClick={() => goToPhoneOtp("ca")}
                  className="group flex flex-col items-center gap-4 border-2 border-gray-200 rounded-2xl p-8 hover:border-black hover:bg-gray-50 transition-all duration-200 cursor-pointer text-center"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gray-100 group-hover:bg-black flex items-center justify-center transition-colors duration-200">
                    <Briefcase className="w-7 h-7 text-gray-500 group-hover:text-white transition-colors duration-200" />
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">CA / Accountant</p>
                    <p className="text-xs text-muted-foreground mt-1">I manage accounts for clients</p>
                  </div>
                </button>
              </div>

              <p className="text-center text-sm text-muted-foreground pt-2">
                Already have an account?{" "}
                <Button variant="link" className="p-0 h-auto text-sm font-medium cursor-pointer text-black hover:opacity-70" onClick={() => setCurrentView("login")}>
                  Sign In.
                </Button>
              </p>
            </div>
          )}

          {/* CA CONTACT */}
          {currentView === "ca-contact" && (
            <div className="space-y-6">
              <button
                onClick={() => setCurrentView("role-select")}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>

              <div className="space-y-2">
                <div className="w-14 h-14 rounded-2xl bg-black flex items-center justify-center mb-4">
                  <Briefcase className="w-7 h-7 text-white" />
                </div>
                <h2 className="text-3xl font-semibold text-foreground">Great to meet you.</h2>
                <p className="text-muted-foreground leading-relaxed">
                  We onboard CA firms and accountants directly. Reach out and we'll get you set up with the right access for your practice.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <a
                  href="mailto:krishna@reakon.in"
                  className="flex items-center gap-4 border border-gray-200 rounded-xl px-5 py-4 hover:border-black hover:bg-gray-50 transition-all duration-200 group"
                >
                  <div className="w-10 h-10 rounded-lg bg-gray-100 group-hover:bg-black flex items-center justify-center transition-colors duration-200 flex-shrink-0">
                    <Mail className="w-5 h-5 text-gray-500 group-hover:text-white transition-colors duration-200" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Email us at</p>
                    <p className="font-medium text-foreground">krishna@reakon.in</p>
                  </div>
                </a>

                <a
                  href="tel:+919810222569"
                  className="flex items-center gap-4 border border-gray-200 rounded-xl px-5 py-4 hover:border-black hover:bg-gray-50 transition-all duration-200 group"
                >
                  <div className="w-10 h-10 rounded-lg bg-gray-100 group-hover:bg-black flex items-center justify-center transition-colors duration-200 flex-shrink-0">
                    <Phone className="w-5 h-5 text-gray-500 group-hover:text-white transition-colors duration-200" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Call us at</p>
                    <p className="font-medium text-foreground">+91 98102 22569</p>
                  </div>
                </a>
              </div>

              <p className="text-center text-sm text-muted-foreground">
                Not a CA?{" "}
                <Button variant="link" className="p-0 h-auto text-sm font-medium cursor-pointer text-black hover:opacity-70" onClick={() => setCurrentView("role-select")}>
                  Go back
                </Button>
              </p>
            </div>
          )}

          {/* PHONE OTP — registration step 3 */}
          {currentView === "phone-otp" && (
            <div className="space-y-6">
              <button
                onClick={() => { setCurrentView("role-select"); setOtp(""); setOtpSent(false); setOtpError("") }}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>

              <div className="space-y-2">
                <h2 className="text-3xl font-semibold text-foreground">Verify your WhatsApp</h2>
                <p className="text-muted-foreground">
                  We'll send a code to <strong>+91 {phone}</strong> to confirm your number.
                </p>
              </div>

              {!otpSent ? (
                <div className="space-y-4">
                  <div className="space-y-3 border border-gray-100 rounded-xl p-4">
                    <p className="text-xs text-muted-foreground font-medium">Required consents</p>
                    <ConsentCheckbox id="consent-terms" checked={consents.terms} onChange={(v) => setConsents((p) => ({ ...p, terms: v }))}>
                      I agree to Reakon's{" "}
                      <Link href="/terms" className="underline text-foreground hover:opacity-70">Terms of Service</Link>
                      {" "}and{" "}
                      <Link href="/privacy" className="underline text-foreground hover:opacity-70">Privacy Policy</Link>.
                    </ConsentCheckbox>
                    <ConsentCheckbox id="consent-gst" checked={consents.gst} onChange={(v) => setConsents((p) => ({ ...p, gst: v }))}>
                      I consent to Reakon accessing my GSTR-2A and GSTR-2B data through WhiteBooks (BVM IT Consulting Services India Private Limited), a licensed GSP, for ITC reconciliation. I can revoke this on gst.gov.in at any time.
                    </ConsentCheckbox>
                    <ConsentCheckbox id="consent-whatsapp" checked={consents.whatsapp} onChange={(v) => setConsents((p) => ({ ...p, whatsapp: v }))}>
                      I consent to receiving service messages from Reakon on WhatsApp — ITC alerts, monthly summaries, and document requests. I can opt out by sending STOP.
                    </ConsentCheckbox>
                  </div>

                  {otpError && <p className="text-sm text-red-500">{otpError}</p>}

                  {TURNSTILE_ENABLED && (
                    <div className="flex justify-center"><Turnstile onToken={setTurnstileToken} resetSignal={turnstileReset} /></div>
                  )}

                  <Button
                    className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-md shadow-none cursor-pointer bg-[#4f6bed] disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={otpLoading || !allConsentsChecked || (TURNSTILE_ENABLED && !turnstileToken)}
                    onClick={handleSendRegistrationOtp}
                  >
                    {otpLoading ? "Please wait…" : "Send OTP on WhatsApp"}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="reg-otp" className="text-sm font-medium text-foreground">Enter OTP</Label>
                    <Input
                      id="reg-otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="• • • • • •"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                      className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black tracking-[0.5em] text-center text-base focus-visible:ring-0 focus-visible:ring-offset-0"
                    />
                  </div>

                  {otpError && (
                    <div className="space-y-2">
                      <p className="text-sm text-red-500">{otpError}</p>
                      {showLoginLink && (
                        <Button
                          variant="outline"
                          className="w-full h-11 text-sm font-medium rounded-lg border-black cursor-pointer"
                          onClick={() => { setCurrentView("login"); setLoginMode("email"); setOtpError(""); setShowLoginLink(false) }}
                        >
                          Sign in instead
                        </Button>
                      )}
                    </div>
                  )}

                  <Button
                    className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-md shadow-none cursor-pointer bg-[#4f6bed] disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={otpLoading || otp.length !== 6}
                    onClick={handleVerifyRegistrationOtp}
                  >
                    {otpLoading ? "Creating account…" : "Verify & Create Account"}
                  </Button>

                  <p className="text-center text-xs text-muted-foreground">
                    Didn't receive it?{" "}
                    <button
                      className="underline cursor-pointer hover:text-foreground transition-colors"
                      onClick={() => { setOtp(""); setOtpSent(false) }}
                    >
                      Resend OTP
                    </button>
                  </p>
                </div>
              )}
            </div>
          )}

        </div>
      </div>
    </div>
  )
}

function ConsentCheckbox({
  id, checked, onChange, children,
}: {
  id: string
  checked: boolean
  onChange: (v: boolean) => void
  children: ReactNode
}) {
  return (
    <label htmlFor={id} className="flex items-start gap-2.5 cursor-pointer group">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 flex-shrink-0 cursor-pointer accent-black" />
      <span className="text-xs text-muted-foreground leading-relaxed group-hover:text-foreground transition-colors">{children}</span>
    </label>
  )
}
