export const runtime = "nodejs"
export const maxDuration = 60

// Reakon AI — the dashboard assistant behind the footer dock (owner + CA portals).
// Reuses the WhatsApp superagent (lib/agent) in READ-ONLY mode: it answers from the
// target user's real GST data via the vetted read tools; allowActions is never set,
// so it can't stage IMS actions / vendor nudges / anything mutating.
//
// WHO it answers about:
//   • business_owner → themselves (session user).
//   • ca             → ONE linked client (clientId required + an ACTIVE ca_client_links
//                      row is verified). A CA can never query a non-client.
// The clicked data-point references from the dock are prepended as context.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { runAgent, type AgentMessage } from "@/lib/agent/loop"
import { rateLimit } from "@/lib/ratelimit"

const MAX_Q = 600
const MAX_REFS = 4
const MAX_HISTORY = 12

export async function POST(req: NextRequest) {
  const token = req.cookies.get("reakon_session")?.value
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const session = await getSession(token)
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user_id as string

  if (!rateLimit(`assistant:${userId}`, 20, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many questions — give it a few minutes." }, { status: 429 })
  }

  const body = await req.json().catch(() => ({}))
  const question = String(body.question ?? "").trim().slice(0, MAX_Q)
  const refs: string[] = Array.isArray(body.refs) ? body.refs.slice(0, MAX_REFS).map((r: unknown) => String(r).slice(0, 300)) : []
  const clientId = body.clientId ? String(body.clientId) : null
  const history: AgentMessage[] = Array.isArray(body.history)
    ? body.history.slice(-MAX_HISTORY).map((m: { role?: string; body?: string }) => ({
        role: m.role === "assistant" ? "assistant" as const : "user" as const,
        body: String(m.body ?? "").slice(0, 2000),
      }))
    : []
  if (!question) return NextResponse.json({ error: "Ask a question." }, { status: 400 })

  const supabase = createServerClient()
  const { data: user } = await supabase.from("users").select("role").eq("id", userId).maybeSingle()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // Resolve WHOSE data the agent reads.
  let targetUserId = userId
  let askerNote = ""
  if (user.role === "ca") {
    if (!clientId) {
      return NextResponse.json({ answer: "Pick a client first — click one of your client rows, then ask me about them." })
    }
    const { data: link } = await supabase
      .from("ca_client_links").select("id")
      .eq("ca_user_id", userId).eq("client_user_id", clientId).eq("status", "active").maybeSingle()
    if (!link) return NextResponse.json({ error: "Not your client." }, { status: 403 })
    targetUserId = clientId
    askerNote = "[NOTE: You are answering the taxpayer's CHARTERED ACCOUNTANT about this client's GST data. Say \"this client\" / \"they\", not \"you\". Be precise and professional — they are a tax practitioner.]\n"
  }

  const refBlock = refs.length
    ? `[REFERENCED DATA POINTS — the asker clicked these on the dashboard; treat them as the subject of the question:\n${refs.map((r) => `• ${r}`).join("\n")}]\n`
    : ""

  try {
    const answer = await runAgent({
      question: `${askerNote}${refBlock}${question}`,
      userId: targetUserId,
      history,
      allowActions: false, // dashboard dock is strictly read-only
    })
    return NextResponse.json({ answer })
  } catch (e) {
    console.error("[assistant] failed:", e instanceof Error ? e.message : e)
    return NextResponse.json({ error: "Couldn't answer right now — try again in a moment." }, { status: 500 })
  }
}
