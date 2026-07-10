export const runtime = "nodejs"

import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { upsertVendorContact } from "@/lib/gst/vendors"
import { rateLimit } from "@/lib/ratelimit"

// Save / update a vendor's WhatsApp number (and optionally email) WITHOUT sending
// a reminder. Lets the owner build up contacts ahead of time, or correct a number
// captured from an invoice. source:"user" overwrites (unlike invoice-OCR capture).
export async function POST(req: Request) {
  const token = (await cookies()).get("reakon_session")?.value
  const session = token ? await getSession(token) : null
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  if (!rateLimit(`vendors-contact:${session.user_id}`, 30, 5 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
  }

  const body = await req.json().catch(() => null)
  if (!body?.vendorName) {
    return NextResponse.json({ error: "vendorName is required" }, { status: 400 })
  }

  const phone = typeof body.phone === "string" ? body.phone.trim() : null
  const email = typeof body.email === "string" ? body.email.trim() : null
  if (!phone && !email) {
    return NextResponse.json({ error: "Provide a phone or email" }, { status: 400 })
  }
  // A WhatsApp number needs enough digits to be dialable.
  if (phone && phone.replace(/\D/g, "").length < 8) {
    return NextResponse.json({ error: "That doesn't look like a valid number" }, { status: 400 })
  }

  try {
    await upsertVendorContact({
      userId: session.user_id,
      vendorGstin: body.vendorGstin ?? null,
      vendorName: String(body.vendorName),
      phone,
      email,
      source: "user",
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Failed to save" }, { status: 500 })
  }
}
