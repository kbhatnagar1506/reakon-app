export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { verifyOtp } from "@/lib/otp"
import { sendMessage } from "@/lib/whatsapp"
import { createSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { phoneToUserId, emailToUserId } from "@/lib/user-id"
import { hashPassword } from "@/lib/argon2"
import { isPilotApproved, SALES_CAL_URL } from "@/lib/pilot"

export async function POST(req: NextRequest) {
  try {
    const { phone, code, consents, name, email, password } = await req.json()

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
      // DELETED-ACCOUNT guard: a phone whose account was deleted must not be revived
      // by re-registering (the legacy phone-only upsert branch would otherwise flip a
      // soft-deleted row back to active). Refuse until it's physically purged.
      const { data: prior } = await supabase
        .from("users").select("id").eq("phone", cleaned).not("deleted_at", "is", null).maybeSingle()
      if (prior) {
        return NextResponse.json({ error: "This account was deleted and can't be re-registered." }, { status: 409 })
      }
      // PILOT gate (defense in depth — the number was checked at send time too):
      // never create an account for an unapproved number, even if someone crafts
      // the request directly.
      if (!isPilotApproved(cleaned)) {
        return NextResponse.json(
          { error: "Reakon is invite-only during our pilot. Book a call and we'll set you up.", action: "contact_sales", salesUrl: SALES_CAL_URL },
          { status: 403 },
        )
      }
      const allConsented = consents?.terms && consents?.gst && consents?.whatsapp
      if (!allConsented) {
        return NextResponse.json({ error: "All three consents are required to create an account." }, { status: 400 })
      }
    }

    let user: { id: string; phone?: string | null; email?: string | null; name?: string | null; role: string; status: string; created_at: string } | null = null
    let userError: unknown = null

    if (result.purpose === "login") {
      // Phone OTP login: update last_login_at only
      const { data, error } = await supabase
        .from("users")
        .update({ last_login_at: new Date().toISOString(), phone_verified: true })
        .eq("phone", cleaned)
        .is("deleted_at", null)   // a deleted account can't be revived by logging back in
        .select("id, phone, role, status, created_at")
        .single()
      user = data
      userError = error
      if (!user) {
        return NextResponse.json({ error: "No account found for this number. Please sign up first." }, { status: 404 })
      }
    } else if (email && password && name) {
      // Email+password+phone registration (new flow)
      const emailLower = (email as string).toLowerCase().trim()
      const userId = emailToUserId(emailLower)

      // Pre-flight: email already registered?
      const { data: existingEmail } = await supabase
        .from("users")
        .select("id")
        .eq("email", emailLower)
        .maybeSingle()

      if (existingEmail) {
        return NextResponse.json(
          { error: "An account with this email already exists. Please sign in instead.", action: "login" },
          { status: 409 }
        )
      }

      // Pre-flight: phone already registered?
      const { data: existingPhone } = await supabase
        .from("users")
        .select("id")
        .eq("phone", cleaned)
        .maybeSingle()

      if (existingPhone) {
        return NextResponse.json(
          { error: "This WhatsApp number is already registered. Please sign in instead.", action: "login" },
          { status: 409 }
        )
      }

      const passwordHash = await hashPassword(password as string)

      const { data, error } = await supabase
        .from("users")
        .insert({
          id: userId,
          email: emailLower,
          name: (name as string).trim(),
          password_hash: passwordHash,
          phone: cleaned,
          phone_verified: true,
          role,
          status: "active",
          last_login_at: new Date().toISOString(),
        })
        .select("id, email, name, phone, role, status, created_at")
        .single()

      if (error) {
        // Race-condition fallback for any unique constraint hit
        if (error.code === "23505") {
          return NextResponse.json(
            { error: "An account with this email or phone already exists. Please sign in instead.", action: "login" },
            { status: 409 }
          )
        }
        throw error
      }
      user = data
      userError = null
    } else {
      // Legacy phone-only registration
      const userId = phoneToUserId(cleaned)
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
        consent_version: "v2.0",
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
