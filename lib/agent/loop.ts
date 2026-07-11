// The WhatsApp GST superagent — a hand-rolled Gemini function-calling loop.
//
// ═══ REAKON AGENT ORCHESTRATION — the whole map ══════════════════════════════
// Three roles, ONE persona (VOICE_BLOCK in prompt.ts), no framework:
//
//  1. Q&A AGENT (this file) — the only role with tools. Serves BOTH surfaces:
//     · WhatsApp inbound (app/api/whatsapp/inbound) — allowActions: true.
//       Action tools only ARM a pending `agent_confirm`; the COMMIT happens on
//       the user's next-turn YES via execAgentConfirm (lib/followups/replies.ts).
//       The agent can never send/push anything within a single turn.
//     · Portal "Reakon AI" dock (/api/assistant → AssistantDock, owner dashboard
//       + CA portal) — the SAME runAgent with allowActions: false (reads only).
//
//  2. INTENT CLASSIFIERS — tiny, temperature-0, single-purpose calls that never
//     act on their own: classifyReplyIntent (yes/no on a pending offer,
//     lib/followups/replies.ts) and classifyVendorReply (a vendor's reply to a
//     filing nudge, lib/gemini.ts).
//
//  3. BRIEF COMPOSER (lib/notify/compose.ts) — writes the proactive daily brief
//     from outbox events. Tool-free, read-free, commit-free: producers decide
//     WHAT to say (lib/notify/events.ts), the drain decides WHEN (IST windows,
//     daily cap, lib/notify/drain.ts), the composer only decides HOW it reads.
//     Deterministic fallback — a model failure can never block a send.
//
// Shared state: whatsapp_messages (conversation memory, THREAD_DEPTH=10),
// whatsapp_pending_actions (ONE armed offer per user, priority + TTL),
// notification_events (the outbox the composer narrates from).
// ══════════════════════════════════════════════════════════════════════════════
//
// Replaces the old routeQuestion→answerQuestion pipeline. The model picks from
// the vetted read/action tools (lib/agent/tools.ts), we execute them
// (lib/agent/impls.ts), feed results back, and repeat until it returns text.
//
// @google/genai 2.8.0 does NOT auto-execute plain functionDeclarations, so we
// drive the loop ourselves: send → detect functionCalls → run impls → append
// functionResponse parts as one user turn → repeat (capped at MAX_TURNS).

import { GoogleGenAI } from "@google/genai"
import type { Content, Part } from "@google/genai"
import { getConnectionView } from "@/lib/gst/auth"
import { AGENT_TOOLS, READ_TOOL_NAMES } from "@/lib/agent/tools"
import { toolImpls } from "@/lib/agent/impls"
import { AGENT_SYSTEM } from "@/lib/agent/prompt"

let _client: GoogleGenAI | null = null
function client(): GoogleGenAI {
  if (_client) return _client
  const apiKey = process.env.GEMINI_API_KEY
  if (apiKey) {
    _client = new GoogleGenAI({ apiKey })
    return _client
  }
  const credJson = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON
  const googleAuthOptions = credJson ? { credentials: JSON.parse(credJson) } : undefined
  _client = new GoogleGenAI({
    vertexai: true,
    project: process.env.GOOGLE_CLOUD_PROJECT,
    location: process.env.GOOGLE_CLOUD_LOCATION ?? "us-central1",
    googleAuthOptions,
  })
  return _client
}

const MODEL = process.env.GEMINI_MODEL ?? "gemini-2.5-flash"
const MAX_TURNS = 6

export interface AgentMessage {
  role: "user" | "assistant"
  body: string
}

/** Live GST connection line prepended to the user's turn so the model never
 *  wrongly claims "not connected" (the prior bug's root cause). */
async function gstStatusPrefix(userId: string): Promise<string> {
  try {
    const c = await getConnectionView(userId)
    if (c.status === "active") return `[GST: CONNECTED — GSTIN ${c.gstin ?? "on file"}. Never tell this user to connect their GST account.]`
    if (c.status === "expired") return `[GST: EXPIRED — the session lapsed; they must reconnect to refresh 2A/2B.]`
    return `[GST: NOT CONNECTED — the user hasn't linked a GST account yet.]`
  } catch {
    return `[GST: status unknown — a read failed; don't assert connection state.]`
  }
}

/**
 * Answer a WhatsApp message with the tool-using agent. Returns the reply string.
 * Never throws — falls back to a safe message on any failure.
 */
export async function runAgent(opts: {
  question: string
  userId: string
  history: AgentMessage[]
  /** When false, only read tools are exposed (no staging/portal/vendor actions).
   *  Used by the read-only diagnostic harness so it can never mutate real data. */
  allowActions?: boolean
}): Promise<string> {
  const { question, userId, history, allowActions = true } = opts
  const t0 = Date.now()

  const prefix = await gstStatusPrefix(userId)

  // Optionally restrict to read tools only (diagnostics / safe mode).
  const tools = allowActions
    ? AGENT_TOOLS
    : [{ functionDeclarations: (AGENT_TOOLS[0].functionDeclarations ?? []).filter((d) => READ_TOOL_NAMES.has(d.name!)) }]

  const contents: Content[] = [
    ...history.map((m) => ({
      role: m.role === "user" ? ("user" as const) : ("model" as const),
      parts: [{ text: m.body }],
    })),
    { role: "user" as const, parts: [{ text: `${prefix}\n\n${question}` }] },
  ]

  const config = {
    systemInstruction: AGENT_SYSTEM,
    temperature: 0.2,
    tools,
  }

  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const res = await client().models.generateContent({ model: MODEL, contents, config })
      const calls = res.functionCalls

      if (!calls || calls.length === 0) {
        const text = res.text?.trim()
        console.log(`[agent] user=${userId} turns=${turn} ${Date.now() - t0}ms → ${text ? "answered" : "empty"}`)
        return text || "Sorry, I couldn't put that together just now. Try rephrasing?"
      }

      // 1) Record the model's own function-call turn verbatim (preserves
      //    thoughtSignature) BEFORE the responses — skipping this is a 400.
      const modelContent: Content =
        res.candidates?.[0]?.content ?? { role: "model", parts: calls.map((fc) => ({ functionCall: fc })) }
      contents.push(modelContent)

      // 2) Execute each call. A throw becomes { error } — never crashes the loop.
      const responseParts: Part[] = []
      for (const call of calls) {
        const name = call.name ?? ""
        const args = (call.args ?? {}) as Record<string, unknown>
        let payload: Record<string, unknown>
        try {
          const impl = toolImpls[name]
          payload = impl ? await impl(args, userId) : { error: `Unknown tool: ${name}` }
        } catch (err) {
          payload = { error: err instanceof Error ? err.message : String(err) }
        }
        const outSize = JSON.stringify(payload).length
        console.log(`[agent] user=${userId} turn=${turn} tool=${name} args=${JSON.stringify(args)} out=${outSize}b`)
        responseParts.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name, response: payload } })
      }

      // 3) Feed all results back as ONE user turn, then loop.
      contents.push({ role: "user", parts: responseParts })
    }

    console.warn(`[agent] user=${userId} hit MAX_TURNS`)
    return "That's taking me more steps than expected — could you narrow it down a little?"
  } catch (err) {
    console.error(`[agent] user=${userId} loop failed:`, err instanceof Error ? err.message : err)
    return "Sorry, something went wrong on my end. Please try again in a moment."
  }
}
