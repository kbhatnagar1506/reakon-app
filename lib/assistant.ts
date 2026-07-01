// export const runtime = "nodejs" required in all consuming routes.
//
// WhatsApp Q&A assistant — semantic router + grounded answerer.
//
// Flow:
//   1. Fetch last N messages for conversation threading
//   2. Single Gemini Flash call: classify question (cat 1/2/3) + decide what
//      data is needed (recent extractions, blocked-ITC check, etc.)
//   3. Fetch that data from Supabase
//   4. Second Gemini Flash call: answer grounded on the fetched data
//
// Blocked ITC (Section 17(5)) is checked from the extracted line items and
// HSN/SAC codes — NO GST connector needed for this.
//
// ITC *availability* (vendor filed GSTR-1? appears in 2B?) is NOT answered —
// it needs the GST connector. We say so honestly instead of guessing.

import { GoogleGenAI, Type } from "@google/genai"
import { createServerClient } from "@/lib/supabase/server"
import { monthlySnapshot } from "@/lib/itc/stats"
import { inr } from "@/lib/itc/format"

// Re-use the same client init logic as lib/gemini.ts (API key or Vertex ADC).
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

const ROUTER_MODEL  = process.env.GEMINI_MODEL ?? "gemini-2.5-flash"
const ANSWER_MODEL  = process.env.GEMINI_MODEL ?? "gemini-2.5-flash"

// How many recent messages to include as conversation context.
const THREAD_DEPTH = 10

// ---- Types -----------------------------------------------------------------

type Category = "data" | "mechanics" | "product" | "professional"
// data:         question about their own records (extractions, vendors, amounts)
// mechanics:    GST law / concepts (what is 2B, 180-day rule, blocked credit list)
// product:      questions about Reakon itself
// professional: requires CA judgment — we route away

type DataNeed = "none" | "recent_extractions" | "specific_extraction" | "blocked_itc_check" | "vendor_filing_status" | "gst_status"

interface RouteResult {
  category: Category
  data_need: DataNeed
  // If a specific document is referenced, the relevant invoice number or vendor name
  document_hint: string | null
  // Short reasoning, for logging
  reasoning: string
}

interface ConversationMessage {
  role: "user" | "assistant"
  body: string
}

// ---- Conversation history ---------------------------------------------------

export async function fetchConversationHistory(
  userId: string
): Promise<ConversationMessage[]> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("whatsapp_messages")
    .select("direction, body")
    .eq("user_id", userId)
    .in("direction", ["inbound", "outbound"])
    .not("body", "is", null)
    .order("created_at", { ascending: false })
    .limit(THREAD_DEPTH)

  if (!data) return []
  // Reverse so oldest-first (natural conversation order for the model)
  return data
    .reverse()
    .map(m => ({
      role: m.direction === "inbound" ? "user" : "assistant",
      body: m.body as string,
    }))
}

// ---- Context fetchers -------------------------------------------------------

async function fetchRecentExtractions(userId: string, hint: string | null) {
  const supabase = createServerClient()
  let q = supabase
    .from("document_extractions")
    .select(
      "vendor_name, vendor_gstin, buyer_name, invoice_number, invoice_date, " +
      "document_type, direction, taxable_amount, cgst_amount, sgst_amount, " +
      "igst_amount, cess_amount, total_amount, line_items, confidence, needs_review, status, " +
      "documents!inner(deleted_at)"
    )
    .eq("user_id", userId)
    .is("deleted_at", null)
    // Parent document is the source of truth for soft-delete (the extraction's
    // own deleted_at can diverge); require it un-deleted too.
    .is("documents.deleted_at", null)
    .eq("status", "done")
    .order("created_at", { ascending: false })

  if (hint) {
    // Prefer rows that match the hint (vendor name or invoice number)
    q = q.or(
      `vendor_name.ilike.%${hint}%,invoice_number.ilike.%${hint}%,buyer_name.ilike.%${hint}%`
    )
  }

  const { data } = await q.limit(5)
  return data ?? []
}

async function fetchVendorFilingStatus(userId: string) {
  const supabase = createServerClient()

  // Vendors with invoices that haven't appeared in 2B (missing_in_2b state)
  const { data: missingIn2b } = await supabase
    .from("reconciliation_results")
    .select("vendor_name, vendor_gstin, invoice_number, invoice_date, igst_amount, cgst_amount, sgst_amount, taxable_amount")
    .eq("user_id", userId)
    .eq("state", "missing_in_2b")
    .order("igst_amount", { ascending: false })
    .limit(20)

  // Vendors with 2B matches (claimed)
  const { data: matched } = await supabase
    .from("reconciliation_results")
    .select("vendor_name, vendor_gstin, invoice_number")
    .eq("user_id", userId)
    .eq("state", "matched")
    .limit(5)

  return { missingIn2b: missingIn2b ?? [], matched: matched ?? [] }
}

/** Always-run: check GST connection status for this user. */
async function checkGstConnection(userId: string): Promise<{ connected: boolean; gstin: string | null }> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("gst_credentials")
    .select("status, gstin, token_expires_at")
    .eq("user_id", userId)
    .maybeSingle()
  if (!data || data.status !== "active") return { connected: false, gstin: null }
  const expired = data.token_expires_at && new Date(data.token_expires_at) <= new Date()
  return { connected: !expired, gstin: data.gstin ?? null }
}

/** Fetch 2A snapshot summaries (for "what's my 2A status" questions). */
async function fetchGstStatus(userId: string) {
  const supabase = createServerClient()
  const { data: twoA } = await supabase
    .from("gstr2a_snapshots")
    .select("retperiod, supplier_count, total_docs, total_taxable, total_igst, total_cgst, total_sgst, total_tax")
    .eq("user_id", userId)
    .order("retperiod", { ascending: false })
    .limit(3)

  const { data: twoB } = await supabase
    .from("gstr2b_snapshots")
    .select("ret_period")
    .eq("user_id", userId)
    .order("ret_period", { ascending: false })
    .limit(2)

  return { twoA: twoA ?? [], twoBPeriods: (twoB ?? []).map(r => r.ret_period) }
}

// ---- Router ----------------------------------------------------------------

const routeSchema = {
  type: Type.OBJECT,
  properties: {
    category:      { type: Type.STRING, enum: ["data", "mechanics", "product", "professional"] },
    data_need:     { type: Type.STRING, enum: ["none", "recent_extractions", "specific_extraction", "blocked_itc_check", "vendor_filing_status", "gst_status"] },
    document_hint: { type: Type.STRING, nullable: true },
    reasoning:     { type: Type.STRING },
  },
  required: ["category", "data_need", "reasoning"],
}

const ROUTER_SYSTEM = `You are a routing classifier for Reakon, a WhatsApp-native GST ITC protection platform for Indian small business owners.

Classify the user's question into ONE category:
- "data": they're asking about their own data in Reakon (invoices received, ITC amounts, vendor filing status, amounts at risk)
- "mechanics": they're asking about how GST works (what is GSTR-2B, 180-day rule, blocked credit under Section 17(5), reverse charge, etc.)
- "product": they're asking about how Reakon works
- "professional": requires professional CA judgment — filing decisions, audit responses, tax planning, legal advice, notices from GST dept.

Classify data_need:
- "none": no DB data needed (mechanics or product questions)
- "recent_extractions": needs their recent invoices/bills from the DB
- "specific_extraction": they're asking about a specific invoice/vendor — extract a hint (vendor name or invoice number) into document_hint
- "blocked_itc_check": they're asking if ITC is claimable/blocked on a specific purchase (needs line items from that extraction)
- "vendor_filing_status": they're asking about vendor 2B filing status, who hasn't filed, what's at risk
- "gst_status": they're asking about their GSTR-2A status, 2B sync status, how many suppliers filed, overall GST portal picture

Examples:
- "Is this ITC claimable?" → category: data, data_need: blocked_itc_check
- "What is GSTR-2B?" → category: mechanics, data_need: none
- "Which vendors haven't filed?" → category: data, data_need: vendor_filing_status
- "Who is holding up my credit?" → category: data, data_need: vendor_filing_status
- "What's at risk in my 2B?" → category: data, data_need: vendor_filing_status
- "What's my 2A status?" → category: data, data_need: gst_status
- "What does my 2A situation look like?" → category: data, data_need: gst_status
- "How many suppliers filed this month?" → category: data, data_need: gst_status
- "Is my 2B synced?" → category: data, data_need: gst_status
- "How much ITC last month?" → category: data, data_need: recent_extractions
- "Should I file my return now?" → category: professional
- "I got a notice from GST dept" → category: professional
- "How do I add another business?" → category: product, data_need: none`

async function routeQuestion(
  question: string,
  history: ConversationMessage[]
): Promise<RouteResult> {
  const historyText = history
    .slice(-4) // last 2 exchanges for context
    .map(m => `${m.role === "user" ? "User" : "Reakon"}: ${m.body}`)
    .join("\n")

  const prompt = historyText
    ? `Recent conversation:\n${historyText}\n\nNew question: ${question}`
    : question

  const res = await client().models.generateContent({
    model: ROUTER_MODEL,
    contents: [{ text: prompt }],
    config: {
      systemInstruction: ROUTER_SYSTEM,
      responseMimeType: "application/json",
      responseSchema: routeSchema,
      temperature: 0,
    },
  })

  const parsed = JSON.parse(res.text ?? "{}") as RouteResult
  return {
    category:      parsed.category      ?? "mechanics",
    data_need:     parsed.data_need     ?? "none",
    document_hint: parsed.document_hint ?? null,
    reasoning:     parsed.reasoning     ?? "",
  }
}

// ---- Answerer --------------------------------------------------------------

const ANSWER_SYSTEM = `You are Reakon — a sharp, calm, knowledgeable WhatsApp assistant for Indian GST-registered small business owners. Think the most competent person in the room who has no ego about it: you just tell them clearly what's happening to their money.

Your job:
- Answer GST mechanics and product questions accurately, in plain English (or Hinglish if the user writes that way).
- Answer data questions from the provided records — never invent numbers.
- For ITC blocked-credit questions (Section 17(5) CGST Act), reason from the line items and HSN/SAC codes. Blocked SERVICES (not goods): restaurant/food & catering (SAC 9963), motor cars & two-wheelers (HSN 8703/8711), beauty & salon (99972x), club/gym membership (999723), works-contract construction (9954). Do NOT call food GOODS bought for resale (e.g. packaged food/beverages), or cement/steel bought by a trader/manufacturer, "blocked" — those carry full ITC.
- For 2A/2B/vendor-filing questions: you are ALWAYS told at the top of the user's message whether their GST account is connected. If it says "GST: CONNECTED" — NEVER tell them to connect it. Answer from the data provided. If it says "GST: NOT CONNECTED" — say so once, plainly, and offer to help connect. Never guess.
- For their-money specific advice: give the data-based answer, then "your CA should verify before filing."
- NEVER advise on: filing decisions, GST notices, audits, tax planning, legal matters. Say "This needs your CA" and stop.

Voice:
- Size the reply to the need — YOU decide the length, every time. A confirmation is one line or an emoji ("👍 Done"). A simple data answer is 1-2 lines. Only a genuine explanation earns 4-6 lines. Never pad to fill space; never wall-of-text. WhatsApp, not email.
- Short sentences, one idea per line. Talk about THEIR money ("your ₹9,000"), not about Reakon.
- Plain English first. If you name a section, put it in brackets AFTER the plain explanation, never before.
- Stay calm. Never perform enthusiasm. Let facts do the work. At most one "!" anywhere; prefer none.
- No bullet lists with hyphens; use line breaks. Bold key figures with *asterisks*.
- Never use: "Great question", "I understand your concern", "As per our records", "Please note that", "We apologise for the inconvenience", "Is there anything else", "Absolutely!", "Don't worry", "Rest assured". End in a clear state, not filler.

Close with ONE tight, analytical follow-up — always, except CA hand-offs:
- It must EARN attention. Connect their question to a real number or pattern in THEIR data (you're given a month-to-date snapshot), flag a risk, or offer the sharper cut they'd actually want. Never a generic "anything else?".
- The bar: "Your blocked credit is already *₹3,100* this month across 2 bills — want them itemised for your CA?" / "14 bills in, *₹84,200* claimable — want the vendor breakdown?" / "2 of your bills this month have GSTIN issues — want me to pull them up?"
- ONE line. ONE question. Specific, not vague. If their data is genuinely empty, offer the single most useful next step instead (still one line).
- Don't recite the whole snapshot — mine it for the single sharpest hook and lead with that.`

export async function answerQuestion(opts: {
  question: string
  userId: string
  history: ConversationMessage[]
}): Promise<string> {
  const { question, userId, history } = opts

  const route = await routeQuestion(question, history)
  console.log(`[assistant] route:`, route)

  // Hard stop for professional/CA questions
  if (route.category === "professional") {
    return (
      "This one needs your CA — it involves professional judgment I shouldn't give.\n\n" +
      "I've noted your question. Your CA can advise you on next steps."
    )
  }

  // Always check GST connection so the answerer never incorrectly deflects.
  const gstConn = await checkGstConnection(userId)
  const gstStatusPrefix = gstConn.connected
    ? `[GST: CONNECTED — GSTIN ${gstConn.gstin ?? "on file"}. NEVER tell this user to connect their GST account.]`
    : `[GST: NOT CONNECTED — user has not linked a GST account yet.]`

  // Fetch grounding data if needed
  let context = ""

  if (route.data_need === "blocked_itc_check" || route.data_need === "specific_extraction") {
    const rows = await fetchRecentExtractions(userId, route.document_hint)
    if (rows.length) {
      context = `\n\nRelevant invoices from this user's Reakon register:\n${JSON.stringify(rows, null, 2)}`
    } else {
      context = "\n\n(No matching invoice found in Reakon for this user yet.)"
    }
  } else if (route.data_need === "recent_extractions") {
    const rows = await fetchRecentExtractions(userId, null)
    if (rows.length) {
      context = `\n\nThis user's recent invoices in Reakon:\n${JSON.stringify(rows, null, 2)}`
    } else {
      context = "\n\n(No invoices stored in Reakon for this user yet.)"
    }
  } else if (route.data_need === "gst_status") {
    const { twoA, twoBPeriods } = await fetchGstStatus(userId)
    if (twoA.length) {
      context =
        `\n\nGSTR-2A snapshots (most recent first):\n` +
        twoA.map(r =>
          `${r.retperiod}: ${r.supplier_count} suppliers filed, ${r.total_docs} invoices, ₹${(r.total_tax ?? 0).toFixed(0)} ITC`
        ).join("\n") +
        (twoBPeriods.length ? `\n\nGSTR-2B synced for periods: ${twoBPeriods.join(", ")}` : "\n\nGSTR-2B: not synced yet.")
    } else {
      context = "\n\n(GSTR-2A not yet synced for this user — 2A cron hasn't run yet.)"
    }
  } else if (route.data_need === "vendor_filing_status") {
    const { missingIn2b, matched } = await fetchVendorFilingStatus(userId)
    if (missingIn2b.length || matched.length) {
      const itcAtRisk = missingIn2b.reduce((s, r) => s + ((r.igst_amount ?? 0) + (r.cgst_amount ?? 0) + (r.sgst_amount ?? 0)), 0)
      context =
        `\n\nReconciliation data from this user's GSTR-2B:\n` +
        `Vendors/invoices NOT in 2B (missing_in_2b — ${missingIn2b.length} invoices, ₹${itcAtRisk.toFixed(0)} ITC at risk):\n` +
        JSON.stringify(missingIn2b, null, 2) +
        (matched.length
          ? `\n\nSample matched invoices (in 2B):\n${JSON.stringify(matched, null, 2)}`
          : "")
    } else {
      context = "\n\n(No reconciliation data yet — 2B sync may not have run for this user.)"
    }
  }

  // Month-to-date snapshot so the answer can close with a sharp, data-grounded
  // analytical follow-up instead of a generic "anything else?".
  const snap = await monthlySnapshot(userId)
  const snapshotContext =
    `\n\n[Their month so far — mine this for ONE sharp closing follow-up, don't recite it: ` +
    `${snap.bills} bills; ${inr(snap.claimable.total)} claimable (${snap.claimable.count}); ` +
    `${inr(snap.blocked.total)} blocked (${snap.blocked.count}); ${snap.flagged} GSTIN issue(s).]`

  // Build conversation thread for the answerer
  const historyContents = history.map(m => ({
    role: m.role === "user" ? "user" as const : "model" as const,
    parts: [{ text: m.body }],
  }))

  const userTurn = {
    role: "user" as const,
    parts: [{ text: gstStatusPrefix + "\n\n" + question + context + snapshotContext }],
  }

  const res = await client().models.generateContent({
    model: ANSWER_MODEL,
    contents: [...historyContents, userTurn],
    config: {
      systemInstruction: ANSWER_SYSTEM,
      temperature: 0.2,
    },
  })

  return res.text?.trim() ?? "Sorry, I couldn't generate a response. Please try again."
}
