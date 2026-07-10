export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { isPilotApproved, SALES_CAL_URL } from "@/lib/pilot"
import { rateLimit } from "@/lib/ratelimit"
import { clientIpFrom } from "@/lib/gst/request-ip"

// Pilot gate check — does this WhatsApp number have approved access to sign up?
// Read-only; the signup itself is re-gated server-side in /api/otp/send +
// /api/otp/verify, so a spoofed { approved: true } here buys nothing.
export async function POST(req: NextRequest) {
  const { phone } = await req.json().catch(() => ({ phone: null }))

  // Public, unauthenticated lookup — throttle per client IP so it can't be used
  // to enumerate pilot-approved phone numbers at volume.
  const clientIp = clientIpFrom(req) ?? "unknown"
  if (!rateLimit(`auth-pilot-check:${clientIp}`, 20, 5 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
  }

  const cleaned = String(phone ?? "").replace(/\s/g, "")
  if (!/^\d{10}$/.test(cleaned)) {
    return NextResponse.json({ error: "Enter a valid 10-digit mobile number." }, { status: 400 })
  }
  return NextResponse.json({ approved: isPilotApproved(cleaned), salesUrl: SALES_CAL_URL })
}
