export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { refreshDueSessions } from "@/lib/gst/auth"

// Keeps GST sessions alive. The GSTN auth token (txn) lives only ~6h; while the
// taxpayer's portal API access is enabled (up to 30 days) we re-stamp it via
// /authentication/refreshtoken with NO new OTP. This sweep refreshes any active
// session within 20 min of lapsing. Idempotent + multi-dyno-safe (atomic claim).
//
// Schedule on Heroku Scheduler every 10 minutes:
//   curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" \
//     "$APP_URL/api/cron/gst-refresh-tokens"
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  try {
    const result = await refreshDueSessions()
    console.log("[cron/gst-refresh-tokens]", result)
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    console.error("[cron/gst-refresh-tokens]", e)
    return NextResponse.json({ ok: false, error: "refresh sweep failed" }, { status: 500 })
  }
}
