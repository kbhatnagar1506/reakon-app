export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { verifyOtp } from "@/lib/otp"
import { sendMessage } from "@/lib/whatsapp"
import { createSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { phoneToUserId } from "@/lib/user-id"

export async function POST(req: NextRequest) {
  try {
    const { phone, code, consents } = await req.json()

    if (!phone || !code) {
      return NextResponse.json({ error: "Phone and OTP are required." }, { status: 400 })
    }

    const cleaned = phone.replace(/\s/g, "")
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null
    const ua = req.headers.get("user-agent") ?? null

    // Verify OTP — role/purpose come from the challenge row (authoritative)
    const result = await verifyOtp(cleaned, code)

    if (!result.ok) {
      const msgs = {
        expired:   "OTP expired. Please request a new one.",
        locked:    "Too many incorrect attempts. Please request a new OTP.",
        incorrect: "Incorrect OTP. Please try again.",
      }
      return NextResponse.json({ error: msgs[result.error] }, { status: 400 })
    }

    const { role } = result
    const supabase = createServerClient()

    // Server-side DPDP gate for registration
    if (result.purpose === "register") {
      const allConsented = consents?.terms && consents?.gst && consents?.whatsapp
      if (!allConsented) {
        return NextResponse.json({ error: "All three consents are required to create an account." }, { status: 400 })
      }
    }

    const userId = phoneToUserId(cleaned)

    let user: { id: string; phone: string; role: string; status: string; created_at: string } | null = null
    let userError: unknown = null

    if (result.purpose === "login") {
      // Login: only update last_login_at — don't overwrite role or any other field
      const { data, error } = await supabase
        .from("users")
        .update({ last_login_at: new Date().toISOString(), phone_verified: true })
        .eq("phone", cleaned)
        .select("id, phone, role, status, created_at")
        .single()
      user = data
      userError = error
      if (!user) {
        return NextResponse.json({ error: "No account found for this number. Please sign up first." }, { status: 404 })
      }
    } else {
      // Register: upsert with all fields including role
      const { data, error } = await supabase
        .from("users")
        .upsert(
          { id: userId, phone: cleaned, role, last_login_at: new Date().toISOString(), phone_verified: true, status: "active" },
          { onConflict: "id", ignoreDuplicates: false }
        )
        .select("id, phone, role, status, created_at")
        .single()
      user = data
      userError = error
    }

    if (userError || !user) {
      console.error("[OTP/verify] user error:", userError)
      return NextResponse.json({ error: "Failed to create account. Please try again." }, { status: 500 })
    }

    // DPDP consent record (append-only; only on registration)
    if (result.purpose === "register" && consents) {
      await supabase.from("consents").insert({
        user_id: user.id,
        event: "granted",
        consent_terms:    !!consents.terms,
        consent_gst_data: !!consents.gst,
        consent_whatsapp: !!consents.whatsapp,
        consent_version: "v1.0",
        notice_locale: "en-IN",
        ip_address: ip ?? null,
        user_agent: ua ?? null,
      })
    }

    // Welcome WhatsApp message — only on first registration
    if (result.purpose === "register") {
      await sendMessage({
        phone: cleaned,
        body: "Welcome to Reakon! 🎉\n\nSave your money. Get your money.\n\nForward your first purchase bill here and we'll start protecting your GST credit right away.",
        mediaUrl: ["https://res.cloudinary.com/dwee0chsc/image/upload/ChatGPT_Image_Jun_15_2026_01_26_07_AM_bmyexx.png"],
        userId: user.id,
      })
    }

    // Mint session — sets HttpOnly reakon_session cookie
    const res = NextResponse.json({ status: "approved", user: { id: user.id, phone: user.phone, role: user.role } })
    await createSession(user.id, "otp", ip, ua, res)

    return res
  } catch (err: unknown) {
    console.error("[OTP/verify]", err)
    const message = err instanceof Error ? err.message : "Verification failed."
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
