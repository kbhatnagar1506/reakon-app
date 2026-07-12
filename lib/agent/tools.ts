// Tool (function) declarations for the WhatsApp GST superagent.
//
// One Tool object holds all functionDeclarations. `userId` is NEVER declared —
// the loop injects it into every impl. Read-tools are safe to auto-invoke;
// action-tools are gated (they only STAGE / PREPARE, and commit on the next
// user turn via handlePendingReply's agent_confirm branch).

import { Type } from "@google/genai"
import type { FunctionDeclaration, Tool } from "@google/genai"

// ---- Read tools -------------------------------------------------------------

const readDecls: FunctionDeclaration[] = [
  {
    name: "get_overview",
    description:
      "The whole picture at once: how much ITC is eligible, what needs the user's attention, " +
      "nearest deadline, and whether GST is connected. Call this for vague asks like 'how am I doing', " +
      "'status', 'summary', or when you're unsure which specific read to use.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_claimable_itc",
    description:
      "The honest rupee ITC the user can legally claim right now — net of Section 17(5) blocked and " +
      "rejected credit. Use for 'how much ITC', 'kitna claim', 'my credit', 'claimable'.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_month_snapshot",
    description:
      "Month-to-date summary of the bills the user FORWARDED (books-side): claimable/blocked totals, flagged " +
      "count, bill count. This is NOT the portal 2B figure — for claimable ITC use get_claimable_itc. " +
      "Cheap catch-all for 'how's my month', 'this month', 'blocked this month'.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_itc_by_month",
    description:
      "12-month GSTR-2B ITC broken down by period, with totals. Use for 'this year', 'by month', " +
      "'last month's ITC', 'trend', 'April vs May'.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_month_detail",
    description:
      "The SUPPLIER-LEVEL breakdown of one past month's GSTR-2B ITC: which vendors contributed, how much ITC each, " +
      "and invoice counts — the detail get_itc_by_month only counts. Use when the user asks 'which suppliers', " +
      "'tell me all', 'name them', 'break down <month>', 'who's in Feb' after a monthly figure. Pass the month as " +
      "'Feb 2026', 'feb', or MMYYYY ('022026'); no year = the most recent such month.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        month: { type: Type.STRING, description: "Month to break down: 'Feb 2026', 'feb', or MMYYYY like '022026'." },
      },
      required: ["month"],
    },
  },
  {
    name: "get_gst_returns",
    description:
      "GSTR-1 (sales) vs GSTR-3B (tax settled + ITC claimed) vs GSTR-2B (purchases) for the year, plus mismatches. " +
      "Use for 'gstr1', 'what I sold', 'my sales', 'does my 1 match my 3b', 'returns', 'filed'. " +
      "totals.filedGapRecoverable is the FILED-3B gap only — for the full 'recoverable now' use get_unclaimed_itc.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_live_2a",
    description:
      "Live GSTR-2A for the current month: which suppliers have filed so far and the taxable/tax showing. " +
      "Use for '2a', 'my 2a', 'who filed this month', 'live'.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_reconciliation",
    description:
      "Bill-vs-2B match results: matched, at-risk (vendor didn't file), needs-review, unbooked. " +
      "Use for 'is my credit safe', 'what's at risk', 'reconcile', 'matched'. " +
      "Set refresh=true only if the user explicitly asks to re-run the match (slower).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        refresh: { type: Type.BOOLEAN, description: "Re-run the reconciliation before reading. Default false.", nullable: true },
      },
    },
  },
  {
    name: "get_vendors",
    description:
      "Vendors risking or blocking the user's credit, at-risk first. Optional vendor_hint to drill into one vendor. " +
      "Use for 'who hasn't filed', 'who owes me credit', 'which vendors', 'chase who', 'acme?'.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        vendor_hint: { type: Type.STRING, description: "Vendor name (partial ok) to filter to one vendor.", nullable: true },
      },
    },
  },
  {
    name: "get_ims_inbox",
    description:
      "The IMS queue: supplier invoices awaiting Accept/Reject/Pending, ITC at stake, next 14th deadline. " +
      "Use for 'ims', 'pending', 'what needs a decision', 'show my invoices to accept'. " +
      "Returns each awaiting invoice with a stable number the user can reference to accept/reject.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_unclaimed_itc",
    description:
      "All recoverable ITC in one place and why: in-2B-not-claimed, supplier-filed-not-in-2B, at-risk. " +
      "Use for 'what am I leaving on the table', 'unclaimed', 'recoverable'.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_deadlines",
    description:
      "ALL of this user's upcoming/overdue GST deadlines, classified by date: GSTR-1 (11th) and GSTR-3B (20th) " +
      "filings, IMS 14th deemed-acceptance, Section 16(4) ITC claim cut-off, and 180-day payment reversals — with " +
      "the single next one and counts of overdue / due-this-week. Use for 'deadline', 'when', 'due', 'last date', " +
      "'what's coming up', 'am I late on anything'.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_documents",
    description:
      "The user's forwarded bills with their ITC verdict (claimable / blocked / GSTIN issue). Optional hint to find " +
      "a specific invoice or vendor. Use for 'my bills', 'that invoice', 'the HDFC one', 'last few bills'.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        hint: { type: Type.STRING, description: "Invoice number or vendor name to filter to.", nullable: true },
        limit: { type: Type.NUMBER, description: "Max bills to return (1-10). Default 5.", nullable: true },
      },
    },
  },
  {
    name: "get_gst_connection",
    description:
      "Whether the user's GST account is connected, which GSTIN, and if the session is live or expired. " +
      "The connection state is already given to you at the top of the user's message — only call this if you need the GSTIN or exact expiry.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_recon_history",
    description:
      "The reconciliation RUN LEDGER: when each run happened, what triggered it (new bill / 2B sync / manual), and " +
      "what CHANGED per run (+2 matched, +1 at-risk…). Pass bill_hint (vendor or invoice no) to get that ONE bill's " +
      "state timeline across runs — when it went at-risk and why. Use for 'what changed', 'since yesterday', " +
      "'when did this go at risk', 'why is this suddenly at risk'.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        bill_hint: { type: Type.STRING, description: "Vendor name or invoice number for a single bill's timeline.", nullable: true },
      },
    },
  },
  {
    name: "get_notification_log",
    description:
      "What Reakon has proactively told this user and what's queued: recent WhatsApp briefs/alerts (with the events " +
      "inside each) and pending not-yet-sent events. Use for 'what did you remind me about', 'why did you message me', " +
      "'did you tell me about X', 'what's coming'.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_upload_status",
    description:
      "Recent dashboard uploads and bulk imports: per-file extraction status and per-import row counts " +
      "(imported / needs-review / duplicates / failed). Use for 'did my upload work', 'how many rows imported', " +
      "'what happened to my CSV'.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
]

// ---- Action tools (gated — stage/prepare only, commit on next turn) ----------

const actionDecls: FunctionDeclaration[] = [
  {
    name: "stage_ims_decision",
    description:
      "Stage an Accept/Reject/Pending decision on IMS invoices LOCALLY (not sent to the portal yet). " +
      "Call get_ims_inbox first so you know the invoice numbers. Pass invoice_numbers (from that list) or leave " +
      "empty to apply to ALL awaiting invoices. After staging, tell the user exactly what you staged and ask them " +
      "to reply YES to send it to the GST portal — never claim it's been sent.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ["A", "R", "P"], description: "A=accept, R=reject, P=pending." },
        invoice_numbers: {
          type: Type.ARRAY,
          items: { type: Type.NUMBER },
          description: "Invoice numbers from get_ims_inbox to act on. Empty/omitted = ALL awaiting invoices.",
          nullable: true,
        },
      },
      required: ["action"],
    },
  },
  {
    name: "prepare_ims_push",
    description:
      "Prepare to PUSH the currently-staged IMS decisions to the live GST portal (irreversible — a Reject drops a " +
      "supplier invoice from the user's 2B). This does NOT push; it arms a confirmation. Only call this after the user " +
      "has clearly asked to send/confirm their staged decisions. After calling, tell them to reply YES to confirm.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "prepare_vendor_nudge",
    description:
      "Prepare a WhatsApp filing-reminder to ONE vendor who is holding up the user's credit (irreversible — messages a " +
      "third party; rate-limited to once per 7 days). Resolve the vendor with get_vendors first. This does NOT send; it " +
      "arms a confirmation. After calling, echo the vendor name + invoice and tell the user to reply YES to send.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        vendor_hint: { type: Type.STRING, description: "Vendor name (partial ok) to nudge." },
      },
      required: ["vendor_hint"],
    },
  },
]

export const AGENT_TOOLS: Tool[] = [{ functionDeclarations: [...readDecls, ...actionDecls] }]

export const READ_TOOL_NAMES = new Set(readDecls.map((d) => d.name!))
export const ACTION_TOOL_NAMES = new Set(actionDecls.map((d) => d.name!))
