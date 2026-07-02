export const runtime = "nodejs"

// TEMPORARY diagnostic — read-only superagent harness. Guarded by CRON_SECRET.
// Runs runAgent (allowActions:false, so it can never stage/push/nudge) against a
// real connected user so we can verify terse-input handling on live data.
// DELETE after verification.

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { runAgent } from "@/lib/agent/loop"

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const body = await req.json().catch(() => null)
  const question = String(body?.question ?? "").trim()
  if (!question) return NextResponse.json({ error: "question required" }, { status: 400 })

  const supabase = createServerClient()

  // Pick the target user: explicit userId, else the first active-GST user.
  let userId = typeof body?.userId === "string" ? body.userId : null
  if (!userId) {
    const { data } = await supabase.from("gst_credentials").select("user_id").eq("status", "active").limit(1).maybeSingle()
    userId = (data?.user_id as string) ?? null
  }
  if (!userId) {
    // Fall back to any user at all, so we still exercise the loop.
    const { data } = await supabase.from("users").select("id").eq("status", "active").limit(1).maybeSingle()
    userId = (data?.id as string) ?? null
  }
  if (!userId) return NextResponse.json({ error: "no user found" }, { status: 404 })

  const t0 = Date.now()
  const reply = await runAgent({ question, userId, history: [], allowActions: false })
  return NextResponse.json({ ok: true, userId, question, reply, ms: Date.now() - t0 })
}
