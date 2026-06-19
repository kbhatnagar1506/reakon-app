export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { flushStaleWindows } from "@/lib/followups/batch"

// Backstop for the in-process debounce flush (covers dyno restarts / multi-dyno).
// Flushes any ingest window that's gone idle but hasn't been summarised yet.
// Protected with CRON_SECRET — pass as Authorization: Bearer <secret>.
// Schedule on Heroku Scheduler at the most frequent interval (every 10 min); the
// in-process timer handles the fast (~45s) path, this just catches stragglers.
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  try {
    const flushed = await flushStaleWindows()
    return NextResponse.json({ ok: true, flushed })
  } catch (e) {
    console.error("[cron/whatsapp-flush-batches]", e)
    return NextResponse.json({ ok: false, error: "flush failed" }, { status: 500 })
  }
}
