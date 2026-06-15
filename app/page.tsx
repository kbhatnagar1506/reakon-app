"use client"

import { useState } from "react"
import type { ReactNode } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Eye, EyeOff, ArrowLeft, Building2, Briefcase, Mail, Phone } from "lucide-react"

type View = "login" | "register" | "forgot" | "role-select" | "ca-contact" | "phone-otp"

export default function LoginPage() {
  const router = useRouter()
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [currentView, setCurrentView] = useState<View>("login")
  const [otpSent, setOtpSent] = useState(false)
  const [phoneOtpSent, setPhoneOtpSent] = useState(false)
  const [phone, setPhone] = useState("")
  const [otp, setOtp] = useState("")
  const [otpLoading, setOtpLoading] = useState(false)
  const [otpError, setOtpError] = useState("")
  const [consents, setConsents] = useState({ terms: false, gst: false, whatsapp: false })

  async function handleSendOtp() {
    setOtpLoading(true)
    setOtpError("")
    try {
      const res = await fetch("/api/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to send OTP.")
      setPhoneOtpSent(true)
    } catch (e: unknown) {
      setOtpError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      setOtpLoading(false)
    }
  }

  async function handleVerifyOtp() {
    setOtpLoading(true)
    setOtpError("")
    try {
      const res = await fetch("/api/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code: otp, consents }),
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

  const allConsentsChecked = consents.terms && consents.gst && consents.whatsapp

  return (
    <div className="min-h-screen flex font-sans">

      {/* ── Left panel ── */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden bg-black">
        <div className="relative z-10 flex flex-col justify-between w-full px-12 py-12">

          <div>
            <Image src="/reakon-logo-white.png" alt="Reakon" width={220} height={64} className="object-contain" />
          </div>

          <div className="flex-1 flex flex-col justify-center">
            <h2 className="text-4xl font-semibold text-white mb-6 leading-tight">
              Save your money.<br />Get your money.
            </h2>
            <p className="text-white/75 text-lg leading-relaxed">
              Forward your bills on WhatsApp. We protect your GST credit and chase what people owe you.
            </p>
          </div>

          <div className="flex justify-between items-center text-white/40 text-xs">
            <Link href="/terms" className="hover:text-white/70 transition-colors">Terms and Conditions</Link>
            <span className="text-white/40">© Reakon Labs Private Limited</span>
            <Link href="/privacy" className="hover:text-white/70 transition-colors">Privacy Policy</Link>
          </div>
        </div>
      </div>

      {/* ── Right panel ── */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-8 bg-white">
        <div className="w-full max-w-md">

          {/* Mobile logo */}
          <div className="lg:hidden text-center mb-8">
            <Image src="/reakon-logo-white.png" alt="Reakon" width={120} height={36} className="object-contain mx-auto invert" />
          </div>

          {/* ── ROLE SELECT ── */}
          {currentView === "role-select" && (
            <div className="space-y-6">
              <button
                onClick={() => setCurrentView("register")}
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
                  onClick={() => setCurrentView("phone-otp")}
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
                  onClick={() => setCurrentView("ca-contact")}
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

          {/* ── CA CONTACT ── */}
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

          {/* ── PHONE OTP ── */}
          {currentView === "phone-otp" && (
            <div className="space-y-6">
              <button
                onClick={() => { setCurrentView("role-select"); setPhoneOtpSent(false); setOtpError(""); setPhone(""); setOtp("") }}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>

              <div className="space-y-2">
                <h2 className="text-3xl font-semibold text-foreground">Verify your number</h2>
                <p className="text-muted-foreground">
                  We'll send a one-time password to your WhatsApp number.
                </p>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="phone" className="text-sm font-medium text-foreground">
                    WhatsApp Number
                  </Label>
                  <div className="flex h-12 rounded-lg border border-gray-200 overflow-hidden focus-within:border-black transition-colors">
                    <div className="flex items-center px-4 bg-gray-50 border-r border-gray-200 text-sm font-medium text-foreground select-none">
                      +91
                    </div>
                    <Input
                      id="phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="98765 43210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                      disabled={phoneOtpSent}
                      className="h-full border-0 rounded-none shadow-none focus:ring-0 bg-white focus-visible:ring-0 focus-visible:ring-offset-0 disabled:bg-gray-50 disabled:text-gray-400"
                    />
                  </div>
                </div>

                {phoneOtpSent && (
                  <div className="space-y-2">
                    <Label htmlFor="reg-otp" className="text-sm font-medium text-foreground">
                      Enter OTP
                    </Label>
                    <Input
                      id="reg-otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="• • • • • •"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                      className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black tracking-[0.5em] text-center text-base"
                    />
                  </div>
                )}

                {otpError && (
                  <p className="text-sm text-red-500">{otpError}</p>
                )}

                {phoneOtpSent && (
                  <div className="space-y-3 pt-2 border-t border-gray-100">
                    <p className="text-xs text-muted-foreground font-medium pt-1">Required consents</p>
                    <ConsentCheckbox id="otp-consent-terms" checked={consents.terms} onChange={(v) => setConsents((p) => ({ ...p, terms: v }))}>
                      I agree to Reakon's{" "}
                      <Link href="/terms" className="underline text-foreground hover:opacity-70">Terms of Service</Link>
                      {" "}and{" "}
                      <Link href="/privacy" className="underline text-foreground hover:opacity-70">Privacy Policy</Link>.
                    </ConsentCheckbox>
                    <ConsentCheckbox id="otp-consent-gst" checked={consents.gst} onChange={(v) => setConsents((p) => ({ ...p, gst: v }))}>
                      I consent to Reakon accessing my GSTR-2A and GSTR-2B data through MasterGST (Tera Software Limited), a licensed GSP, for ITC reconciliation. I can revoke this on gst.gov.in at any time.
                    </ConsentCheckbox>
                    <ConsentCheckbox id="otp-consent-whatsapp" checked={consents.whatsapp} onChange={(v) => setConsents((p) => ({ ...p, whatsapp: v }))}>
                      I consent to receiving service messages from Reakon on WhatsApp — ITC alerts, monthly summaries, and document requests. I can opt out by sending STOP.
                    </ConsentCheckbox>
                  </div>
                )}

                <Button
                  className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-lg shadow-none cursor-pointer bg-black disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={otpLoading || (!phoneOtpSent && phone.length !== 10) || (phoneOtpSent && (otp.length !== 6 || !consents.terms || !consents.gst || !consents.whatsapp))}
                  onClick={phoneOtpSent ? handleVerifyOtp : handleSendOtp}
                >
                  {otpLoading ? "Please wait…" : phoneOtpSent ? "Verify OTP" : "Send OTP on WhatsApp"}
                </Button>

                {phoneOtpSent && (
                  <p className="text-center text-xs text-muted-foreground">
                    Didn't receive it?{" "}
                    <button
                      className="underline cursor-pointer hover:text-foreground transition-colors"
                      onClick={() => { setPhoneOtpSent(false); setOtp(""); setOtpError("") }}
                    >
                      Resend OTP
                    </button>
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ── LOGIN / REGISTER / FORGOT ── */}
          {(currentView === "login" || currentView === "register" || currentView === "forgot") && (
            <div className="space-y-6">

              <div className="space-y-2 text-center">
                {currentView === "forgot" && (
                  <Button
                    variant="ghost"
                    onClick={() => setCurrentView("login")}
                    className="absolute left-8 top-8 p-2 hover:bg-gray-100 cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                )}
                <h2 className="text-3xl text-foreground">
                  {currentView === "login" && "Welcome Back"}
                  {currentView === "register" && "Create Account"}
                  {currentView === "forgot" && "Reset Password"}
                </h2>
                <p className="text-muted-foreground">
                  {currentView === "login" && "Good to have you back. Your ITC position is waiting."}
                  {currentView === "register" && "Join Reakon and start protecting your GST credit."}
                  {currentView === "forgot" && "Enter your email address and we'll send you a reset link."}
                </p>
              </div>

              <div className="space-y-4">
                {currentView === "register" && (
                  <div className="space-y-2">
                    <Label htmlFor="name" className="text-sm font-medium text-foreground">Full Name</Label>
                    <Input id="name" type="text" placeholder="John Doe" className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black" />
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="email" className="text-sm font-medium text-foreground">Email</Label>
                  <Input id="email" type="email" placeholder="you@company.com" className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black" />
                </div>

                {currentView !== "forgot" && (
                  <div className="space-y-2">
                    <Label htmlFor="password" className="text-sm font-medium text-foreground">Password</Label>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        placeholder="Enter password"
                        className="h-12 pr-10 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black"
                      />
                      <Button type="button" variant="ghost" size="sm" className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent cursor-pointer" onClick={() => setShowPassword(!showPassword)}>
                        {showPassword ? <EyeOff className="h-4 w-4 text-muted-foreground" /> : <Eye className="h-4 w-4 text-muted-foreground" />}
                      </Button>
                    </div>
                  </div>
                )}

                {currentView === "register" && (
                  <div className="space-y-2">
                    <Label htmlFor="confirmPassword" className="text-sm font-medium text-foreground">Confirm Password</Label>
                    <div className="relative">
                      <Input
                        id="confirmPassword"
                        type={showConfirmPassword ? "text" : "password"}
                        placeholder="Confirm password"
                        className="h-12 pr-10 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black"
                      />
                      <Button type="button" variant="ghost" size="sm" className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent cursor-pointer" onClick={() => setShowConfirmPassword(!showConfirmPassword)}>
                        {showConfirmPassword ? <EyeOff className="h-4 w-4 text-muted-foreground" /> : <Eye className="h-4 w-4 text-muted-foreground" />}
                      </Button>
                    </div>
                  </div>
                )}

                {currentView === "login" && (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <input type="checkbox" id="remember" className="rounded border-gray-300 cursor-pointer accent-black" />
                      <Label htmlFor="remember" className="text-sm text-muted-foreground cursor-pointer">Remember Me</Label>
                    </div>
                    <Button variant="link" className="p-0 h-auto text-sm cursor-pointer text-black hover:opacity-70" onClick={() => setCurrentView("forgot")}>
                      Forgot Your Password?
                    </Button>
                  </div>
                )}

                {currentView === "register" && (
                  <div className="space-y-3 pt-2 border-t border-gray-100">
                    <p className="text-xs text-muted-foreground font-medium pt-1">Required consents</p>
                    <ConsentCheckbox id="consent-terms" checked={consents.terms} onChange={(v) => setConsents((p) => ({ ...p, terms: v }))}>
                      I agree to Reakon's{" "}
                      <Link href="/terms" className="underline text-foreground hover:opacity-70">Terms of Service</Link>
                      {" "}and{" "}
                      <Link href="/privacy" className="underline text-foreground hover:opacity-70">Privacy Policy</Link>.
                    </ConsentCheckbox>
                    <ConsentCheckbox id="consent-gst" checked={consents.gst} onChange={(v) => setConsents((p) => ({ ...p, gst: v }))}>
                      I consent to Reakon accessing my GSTR-2A and GSTR-2B data through MasterGST (Tera Software Limited), a licensed GSP, for ITC reconciliation. I can revoke this on gst.gov.in at any time.
                    </ConsentCheckbox>
                    <ConsentCheckbox id="consent-whatsapp" checked={consents.whatsapp} onChange={(v) => setConsents((p) => ({ ...p, whatsapp: v }))}>
                      I consent to receiving service messages from Reakon on WhatsApp — ITC alerts, monthly summaries, and document requests. I can opt out by sending STOP.
                    </ConsentCheckbox>
                  </div>
                )}
              </div>

              {/* Primary CTA */}
              <Button
                className="w-full h-12 text-sm font-medium text-white hover:opacity-90 rounded-lg shadow-none cursor-pointer bg-black disabled:opacity-40 disabled:cursor-not-allowed"
                disabled={currentView === "register" && !allConsentsChecked}
                onClick={() => { if (currentView === "register") setCurrentView("role-select") }}
              >
                {currentView === "login" && "Log In"}
                {currentView === "register" && "Create Account"}
                {currentView === "forgot" && "Send Reset Link"}
              </Button>

              {/* OTP alternative — login only */}
              {currentView === "login" && (
                <>
                  <div className="relative">
                    <div className="absolute inset-0 flex items-center">
                      <Separator className="w-full" />
                    </div>
                    <div className="relative flex justify-center text-xs uppercase">
                      <span className="bg-white px-2 text-muted-foreground">Or Login With OTP</span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="mobile" className="text-sm font-medium text-foreground">Mobile Number</Label>
                      <Input id="mobile" type="tel" placeholder="+91 98765 43210" className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black" />
                    </div>

                    {otpSent && (
                      <div className="space-y-2">
                        <Label htmlFor="otp" className="text-sm font-medium text-foreground">Enter OTP</Label>
                        <Input id="otp" type="text" inputMode="numeric" maxLength={6} placeholder="• • • • • •" className="h-12 border-gray-200 focus:ring-0 shadow-none rounded-lg bg-white focus:border-black tracking-[0.5em] text-center text-base" />
                      </div>
                    )}

                    <Button variant="outline" className="w-full h-12 border-gray-200 rounded-lg shadow-none cursor-pointer hover:bg-gray-50 hover:text-gray-900" onClick={() => setOtpSent(true)}>
                      {otpSent ? "Verify OTP" : "Send OTP"}
                    </Button>

                    {otpSent && (
                      <p className="text-center text-xs text-muted-foreground">
                        Didn't receive it?{" "}
                        <button className="underline cursor-pointer hover:text-foreground transition-colors" onClick={() => setOtpSent(false)}>
                          Resend OTP
                        </button>
                      </p>
                    )}
                  </div>
                </>
              )}

              {/* Bottom nav */}
              <div className="text-center text-sm text-muted-foreground">
                {currentView === "login" && (
                  <>
                    New to Reakon?{" "}
                    <Button variant="link" className="p-0 h-auto text-sm font-medium cursor-pointer text-black hover:opacity-70" onClick={() => setCurrentView("register")}>
                      Sign up
                    </Button>
                  </>
                )}
                {currentView === "register" && (
                  <>
                    Already have an account?{" "}
                    <Button variant="link" className="p-0 h-auto text-sm font-medium cursor-pointer text-black hover:opacity-70" onClick={() => setCurrentView("login")}>
                      Sign In.
                    </Button>
                  </>
                )}
                {currentView === "forgot" && (
                  <>
                    Remember your password?{" "}
                    <Button variant="link" className="p-0 h-auto text-sm font-medium cursor-pointer text-black hover:opacity-70" onClick={() => setCurrentView("login")}>
                      Back to Login.
                    </Button>
                  </>
                )}
              </div>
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
