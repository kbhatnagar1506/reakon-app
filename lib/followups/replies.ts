// Reply handling for the in-flight offer. When a pending action exists and the
// user's text reads as a response to it, we execute (or decline) and return the
// reply. Otherwise return null so the caller falls through to the Q&A assistant.
//
// Intent is read by a tiny Gemini call so "yes" / "haan" / "go ahead" / "no leave
// it" / "actually what's my total" all resolve correctly across languages.

import { GoogleGenAI, Type } from "@google/genai"
import { getPendingAction, clearPendingAction, type PendingAction } from "@/lib/followups/state"
import { classifyItc } from "@/lib/itc/engine"
import { saveItcVerdict, loadExtractionResult, markSuperseded } from "@/lib/extract"
import { inr } from "@/lib/itc/format"
import {
  monthlyClaimableItc,
  monthlyBlockedTally,
  monthlyFlaggedCount,
  monthlyBlockedList,
  vendorRunningTotal,
  vendorBillCount,
} from "@/lib/itc/stats"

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

// Plain-English description of each offer, fed to the intent classifier.
const OFFER_DESC: Record<PendingAction["action_type"], string> = {
  confirm_duplicate: "whether the bill they just re-sent is a corrected version of one we already have",
  connect_gst:       "whether they want to connect their GST account now",
  itc_snapshot:      "whether they want this month's full ITC snapshot",
  blocked_tally:     "whether they want the list of blocked-credit bills for their CA",
  vendor_total:      "whether they want a vendor's running ITC total",
}

type Intent = "yes" | "no" | "other"

async function classifyReplyIntent(text: string, offerDesc: string): Promise<Intent> {
  const schema = {
    type: Type.OBJECT,
    properties: { intent: { type: Type.STRING, enum: ["yes", "no", "other"] } },
    required: ["intent"],
  }
  try {
    const res = await client().models.generateContent({
      model: MODEL,
      contents: [{ text: `We just asked the user ${offerDesc}.\n\nTheir reply: "${text}"\n\nIs this an affirmative yes, a negative no, or something else (a new/unrelated question)?` }],
      config: { responseMimeType: "application/json", responseSchema: schema, temperature: 0 },
    })
    const parsed = JSON.parse(res.text ?? "{}") as { intent?: Intent }
    return parsed.intent ?? "other"
  } catch {
    // On classifier failure, treat as unrelated so we don't act on a guess.
    return "other"
  }
}

function connectLink(): string {
  const base = process.env.APP_URL ?? "https://reakon-auth-82d7cb8eea61.herokuapp.com"
  return `${base.replace(/\/$/, "")}/dashboard/connectors`
}

// ---- Executors -------------------------------------------------------------

async function execItcSnapshot(userId: string): Promise<string> {
  const [claimable, blocked, flagged] = await Promise.all([
    monthlyClaimableItc(userId),
    monthlyBlockedTally(userId),
    monthlyFlaggedCount(userId),
  ])
  const lines = ["📊 This month so far"]
  lines.push(`✅ ${inr(claimable.total)} claimable · ${claimable.count} bill${claimable.count === 1 ? "" : "s"}`)
  if (blocked.count > 0) lines.push(`⚠️ ${inr(blocked.total)} blocked · ${blocked.count} bill${blocked.count === 1 ? "" : "s"}`)
  if (flagged > 0) lines.push(`🚩 ${flagged} need${flagged === 1 ? "s" : ""} attention`)
  lines.push("", "Connect your GST account and I'll confirm what's actually landed in your 2B.")
  return lines.join("\n")
}

async function execBlockedTally(userId: string): Promise<string> {
  const rows = await monthlyBlockedList(userId)
  if (!rows.length) return "Nothing blocked this month — all your credit is clean. 📋"
  const total = rows.reduce((s, r) => s + (r.amount ?? 0), 0)
  const lines = [`⚠️ Blocked credit this month — ${inr(total)}`, ""]
  for (const r of rows) lines.push(`• ${r.vendor ?? "Unknown"} — ${inr(r.amount)}`)
  lines.push("", "Your CA can keep this aside at filing — these aren't claimable.")
  return lines.join("\n")
}

async function execVendorTotal(userId: string, vendor: string): Promise<string> {
  const [t, n] = await Promise.all([vendorRunningTotal(userId, vendor), vendorBillCount(userId, vendor)])
  return `${vendor}: ${inr(t.total)} claimable across ${n} bill${n === 1 ? "" : "s"} so far.`
}

async function execConfirmDuplicate(p: PendingAction): Promise<string> {
  const supersedes = typeof p.payload?.supersedes === "string" ? (p.payload.supersedes as string) : null
  if (supersedes) await markSuperseded(supersedes)
  // Promote the re-sent bill from "duplicate" to its real verdict so it counts.
  if (p.document_id) {
    const res = await loadExtractionResult(p.document_id)
    if (res) {
      const verdict = await classifyItc(res, {}) // no live GSTIN check on a correction
      await saveItcVerdict({ documentId: p.document_id, result: res, verdict })
    }
  }
  return "👍 Updated — I'll use the new bill and drop the earlier one."
}

/**
 * If a fresh pending offer exists and `text` responds to it, execute and return
 * the reply. Returns null when there's no pending offer or the message isn't a
 * response (caller should hand off to the Q&A assistant).
 */
export async function handlePendingReply(opts: {
  userId: string
  text: string
}): Promise<string | null> {
  const { userId, text } = opts
  const pending = await getPendingAction(userId)
  if (!pending) return null

  const intent = await classifyReplyIntent(text, OFFER_DESC[pending.action_type])

  // Not a response to our offer — let it expire on its own and hand off to Q&A.
  if (intent === "other") return null

  await clearPendingAction(userId)

  if (intent === "no") {
    if (pending.action_type === "confirm_duplicate") {
      return "👍 Kept the original, ignored the duplicate."
    }
    return "👍 No problem."
  }

  // Affirmative — execute.
  switch (pending.action_type) {
    case "itc_snapshot":
      return execItcSnapshot(userId)
    case "blocked_tally":
      return execBlockedTally(userId)
    case "vendor_total": {
      const vendor = typeof pending.payload?.vendor === "string" ? (pending.payload.vendor as string) : null
      return vendor ? execVendorTotal(userId, vendor) : "I couldn't find that vendor — send me a bill from them and I'll track it."
    }
    case "confirm_duplicate":
      return execConfirmDuplicate(pending)
    case "connect_gst":
      return `Here you go — open Connectors and link your GST account (takes a minute):\n${connectLink()}`
  }
}
