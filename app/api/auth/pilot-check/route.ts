export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { isPilotApproved, SALES_CAL_URL } from "@/lib/pilot"

// Pilot gate check — does this WhatsApp number have approved access to sign up?
// Read-only; the signup itself is re-gated server-side in /api/otp/send +
// /api/otp/verify, so a spoofed { approved: true } here buys nothing.
export async function POST(req: NextRequest) {
  const { phone } = await req.json().catch(() => ({ phone: null }))
  const cleaned = String(phone ?? "").replace(/\s/g, "")
  if (!/^\d{10}$/.test(cleaned)) {
    return NextResponse.json({ error: "Enter a valid 10-digit mobile number." }, { status: 400 })
  }
  return NextResponse.json({ approved: isPilotApproved(cleaned), salesUrl: SALES_CAL_URL })
}
