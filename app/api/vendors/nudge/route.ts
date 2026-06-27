export const runtime = "nodejs"

import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { nudgeVendor } from "@/lib/gst/recovery"

const REASON_MSG: Record<string, string> = {
  not_found: "Add the vendor's WhatsApp number first.",
  no_phone: "Add the vendor's WhatsApp number first.",
  opted_out: "This vendor has opted out of reminders.",
  rate_limited: "Already reminded in the last 7 days.",
}

export async function POST(req: Request) {
  const token = (await cookies()).get("reakon_session")?.value
  const session = token ? await getSession(token) : null
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body?.vendorName || !body?.invoiceNo) {
    return NextResponse.json({ error: "vendorName and invoiceNo are required" }, { status: 400 })
  }

  // The "on behalf of {{2}}" name = the user's own registered legal name.
  const supabase = createServerClient()
  const { data: user } = await supabase
    .from("users")
    .select("legal_name, name")
    .eq("id", session.user_id)
    .maybeSingle()
  const yourLegalName = (user?.legal_name as string) || (user?.name as string) || "your business"

  const result = await nudgeVendor({
    userId: session.user_id,
    vendorGstin: body.vendorGstin ?? null,
    vendorName: String(body.vendorName),
    phone: body.phone ?? null,
    invoiceNo: String(body.invoiceNo),
    invoiceDate: String(body.invoiceDate ?? ""),
    yourLegalName,
  })

  if (!result.ok) {
    return NextResponse.json({ ok: false, reason: result.reason, error: REASON_MSG[result.reason] }, { status: 409 })
  }
  return NextResponse.json({ ok: true })
}
