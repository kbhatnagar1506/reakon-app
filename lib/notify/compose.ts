// The proactive brief composer — turns a bundle of notification events into ONE
// natural WhatsApp message, in the same Reakon voice as the Q&A agent (shared
// VOICE_BLOCK). Writes only: no tools, no reads, no actions. One Gemini call,
// deterministic bullet fallback so a model hiccup never blocks a send.

import { GoogleGenAI } from "@google/genai"
import { VOICE_BLOCK } from "@/lib/agent/prompt"
import { inr } from "@/lib/format"

let _client: GoogleGenAI | null = null
function client(): GoogleGenAI {
  if (_client) return _client
  const apiKey = process.env.GEMINI_API_KEY
  if (apiKey) { _client = new GoogleGenAI({ apiKey }); return _client }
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

export interface BriefEvent {
  kind: string
  priority: string
  payload: Record<string, unknown>
}

const MAX_NARRATED = 6 // events the model sees in full; the rest become "and N more"

const COMPOSER_SYSTEM = `You are Reakon writing ONE PROACTIVE WhatsApp brief to a business owner — they did NOT just ask a question; you are reaching out because things happened with their GST money.

${VOICE_BLOCK}

BRIEF RULES:
- 2–6 short lines TOTAL. Lead with the single most valuable/urgent thing (events are sorted urgent-first).
- Weave multiple events into one natural note — never a labeled list of "events".
- Money first, jargon last. Every rupee figure in *asterisks*, Indian format.
- If a vendor was already auto-reminded (payload nudged=true), SAY so ("I've reminded them") — the owner should know it's handled.
- If an amount is an estimate (payload isEstimate=true), prefix it with ≈.
- End with at most ONE short question or CTA — or none. "Reply LIST to act" only when an IMS event is present.
- Output ONLY the message text. No preamble, no quotes, no markdown headings.`

/** Deterministic fallback — never let a Gemini hiccup block a windowed send. */
export function fallbackBrief(events: BriefEvent[]): string {
  const lines: string[] = ["📌 Reakon update:"]
  for (const e of events.slice(0, MAX_NARRATED)) {
    const p = e.payload
    switch (e.kind) {
      case "twob_ready":
        lines.push(`• Your ${p.periodLabel ?? "latest"} 2B is in — *${inr(Number(p.itcAvailable ?? 0))}* claimable.`)
        break
      case "recon_risk_new":
        lines.push(`• ${p.vendor ?? "A vendor"} hasn't filed ${p.invoiceNo ? `(${p.invoiceNo})` : "an invoice"} — *${inr(Number(p.tax ?? 0))}* at risk.`)
        break
      case "itc_landed":
        lines.push(`• ${p.vendor ?? "A vendor"} filed — *${inr(Number(p.tax ?? 0))}* of credit landed in your 2B.`)
        break
      case "vendor_unfiled_predeadline":
        lines.push(`• ${p.vendor ?? "A vendor"}'s GSTR-1 closes in ${p.daysLeft} day${Number(p.daysLeft) === 1 ? "" : "s"} — *${inr(Number(p.tax ?? 0))}* of your credit rides on it${p.nudged ? " (I've reminded them)" : ""}.`)
        break
      case "deadline_generic":
        lines.push(`• ${p.subject ?? "A GST deadline"} is due ${p.timing ?? "soon"}.`)
        break
      case "ims_deadline":
        lines.push(`• ${p.count ?? "Some"} IMS invoice${Number(p.count) === 1 ? "" : "s"} (${inr(Number(p.taxAtStake ?? 0))}) near the accept-by date — reply LIST to act.`)
        break
      default:
        break
    }
  }
  if (events.length > MAX_NARRATED) lines.push(`… and ${events.length - MAX_NARRATED} more on your dashboard.`)
  lines.push("Details: https://app.reakon.in/dashboard")
  return lines.join("\n")
}

export async function composeBrief(events: BriefEvent[], ownerName?: string | null): Promise<string> {
  const urgentFirst = [...events].sort((a, b) => (a.priority === "urgent" ? -1 : 0) - (b.priority === "urgent" ? -1 : 0))
  const narrated = urgentFirst.slice(0, MAX_NARRATED)
  const extra = urgentFirst.length - narrated.length

  try {
    const res = await client().models.generateContent({
      model: MODEL,
      contents: [{
        role: "user",
        parts: [{
          text:
            `Owner: ${ownerName || "the business owner"}\n` +
            `Events (urgent first, JSON):\n${JSON.stringify(narrated.map((e) => ({ kind: e.kind, priority: e.priority, ...e.payload })))}` +
            (extra > 0 ? `\nPlus ${extra} more minor events — mention only as "and ${extra} more".` : ""),
        }],
      }],
      config: {
        systemInstruction: COMPOSER_SYSTEM,
        temperature: 0.4,
        maxOutputTokens: 500,
        // 2.5-flash's adaptive thinking is on by default and its tokens count
        // AGAINST maxOutputTokens — for a short deterministic writing task like
        // this, invisible reasoning tokens can eat the whole budget and cut the
        // visible reply off mid-sentence (finishReason:MAX_TOKENS, but res.text
        // still non-empty, so the naive length check below waved it through).
        // This IS what shipped a truncated brief ("Your ITC of ₹1,17,871 from")
        // to a real user. No reasoning is needed to write a 2-6 line note.
        thinkingConfig: { thinkingBudget: 0 },
      },
    })
    const finishReason = res.candidates?.[0]?.finishReason
    const text = res.text?.trim()
    // finishReason must be STOP (a natural end) — MAX_TOKENS/SAFETY/etc. mean the
    // text is truncated or suspect even if non-empty. This is the guard that was
    // missing: never send a reply the model didn't actually finish.
    if (text && text.length > 10 && finishReason === "STOP") return text
    console.warn(`[notify/compose] rejecting model output (finishReason=${finishReason}, len=${text?.length ?? 0}) — using fallback`)
    return fallbackBrief(urgentFirst)
  } catch (e) {
    console.error("[notify/compose] model failed — using fallback:", e instanceof Error ? e.message : e)
    return fallbackBrief(urgentFirst)
  }
}
