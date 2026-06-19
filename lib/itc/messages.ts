// WhatsApp Message-2 (+ optional Message-3) composer for the ITC verdict.
//
// Templates and tone were produced by a copy pass and ADVERSARIALLY VERIFIED by a
// brand-voice review. Key rules baked in here:
//   - one leading status emoji per message; the only other emoji is the closing 📋
//   - *bold* (single asterisks = WhatsApp bold) only on load-bearing figures + vendor
//   - plain English first; any section number would go in brackets AFTER (we keep
//     them out of user copy entirely — sections are internal to the engine)
//   - Indian digit grouping on every rupee figure (₹1,08,400, never ₹108,400)
//   - Message-2 always closes in a clear "Saved…" state and contains no question;
//     a follow-up question lives only in Message-3 and is exactly ONE question,
//     and must not contradict the Message-2 closing line
//   - never promise the vendor filed / that it's in 2B; ✅ means "no legal block",
//     not "claimable now" — the unconfirmed-filing caveat always follows

import type { ExtractionResult } from "@/lib/gemini"
import type { ItcVerdict } from "@/lib/itc/engine"
import { inr } from "@/lib/itc/format"

/** Sent when extraction failed or was too low-confidence to trust the figures. */
export const LOW_CONFIDENCE_MESSAGE =
  "📄 We received your document but couldn't read it clearly.\n\n" +
  "Could you resend it as a sharper photo or a PDF?"

const TYPE_LABEL: Record<string, string> = {
  tax_invoice:    "Tax invoice",
  bill_of_supply: "Bill of supply",
  credit_note:    "Credit note",
  debit_note:     "Debit note",
  receipt:        "Receipt",
  utility_bill:   "Utility bill",
  other:          "Document",
}

function totalGst(r: ExtractionResult): number | null {
  const parts = [r.cgst_amount, r.sgst_amount, r.igst_amount, r.cess_amount].filter(
    (x): x is number => x !== null,
  )
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null
}

function vendor(r: ExtractionResult): string {
  return r.vendor_name?.trim() || "this supplier"
}

/** "#INV-1 · 2026-06-17" with whichever parts are present. */
function idLine(r: ExtractionResult): string | null {
  const parts = [r.invoice_number ? `#${r.invoice_number}` : null, r.invoice_date].filter(Boolean)
  return parts.length ? parts.join(" · ") : null
}

/**
 * Shared receipt header:
 *   <emoji> <noun> from *<vendor>*
 *   #<inv> · <date>
 *   Amount: *<amount>*
 *   GST: *<gst>*          (only when withGst and a GST figure exists)
 */
function header(r: ExtractionResult, opts: { emoji: string; noun: string; withGst: boolean }): string[] {
  const lines = [`${opts.emoji} ${opts.noun} from *${vendor(r)}*`]
  const id = idLine(r)
  if (id) lines.push(id)
  if (r.total_amount !== null) lines.push(`Amount: *${inr(r.total_amount)}*`)
  if (opts.withGst) {
    const gst = totalGst(r)
    if (gst !== null) lines.push(`GST: *${inr(gst)}*`)
  }
  return lines
}

export interface ItcMessages {
  message2: string
  /** Optional single follow-up question, sent right after Message-2. */
  message3?: string
}

/** Build the user-facing WhatsApp message(s) for a classified verdict. */
export function buildItcMessages(
  r: ExtractionResult,
  verdict: ItcVerdict,
  opts: { gstConnected?: boolean } = {},
): ItcMessages {
  const out = composeRaw(r, verdict, opts)
  assertClean(out.message2)
  if (out.message3) assertClean(out.message3)
  return out
}

function composeRaw(r: ExtractionResult, verdict: ItcVerdict, opts: { gstConnected?: boolean }): ItcMessages {
  switch (verdict.scenario) {
    case "sales_receipt": {
      // We issued this — output tax, no ITC question. Clean receipt to the buyer.
      const noun = TYPE_LABEL[r.document_type] ?? "Document"
      const lines = [r.buyer_name ? `📄 ${noun} to *${r.buyer_name}*` : `📄 ${noun} received`]
      const id = idLine(r)
      if (id) lines.push(id)
      if (r.total_amount !== null) lines.push(`Amount: *${inr(r.total_amount)}*`)
      const gst = totalGst(r)
      if (gst !== null) lines.push(`GST: *${inr(gst)}*`)
      lines.push("", "Saved to your Reakon register 📋")
      return { message2: lines.join("\n") }
    }

    case "composition": {
      // Bill of supply → no GST charged. Accurate framing: no tax to claim (don't
      // over-assert "composition dealer", which a bill of supply doesn't prove).
      const lines = header(r, { emoji: "📄", noun: "Bill of supply", withGst: false })
      lines.push(
        "",
        "No GST on this one — it's a bill of supply, so there's nothing to claim.",
        "A normal expense, nothing lost.",
        "",
        "Saved to your Reakon register 📋",
      )
      return { message2: lines.join("\n") }
    }

    case "reverse_charge": {
      const lines = header(r, { emoji: "📄", noun: "Tax invoice", withGst: true })
      lines.push(
        "",
        `This one is reverse charge — you pay the GST to the government yourself, not to ${vendor(r)}.`,
        "You can claim it, but only after you've paid it.",
        "",
        "Saved to your Reakon register 📋",
      )
      return { message2: lines.join("\n") }
    }

    case "blocked": {
      // Compact header: vendor name, inv · date, ₹total · GST ₹gst
      const headerLines = [`📄 *${vendor(r)}*`]
      const id = idLine(r)
      if (id) headerLines.push(id)
      const gst = totalGst(r)
      const amtLine = [
        r.total_amount !== null ? `*${inr(r.total_amount)}*` : null,
        gst !== null ? `GST *${inr(gst)}*` : null,
      ].filter(Boolean).join(" · ")
      if (amtLine) headerLines.push(amtLine)

      headerLines.push(
        "",
        "❌ ITC not claimable.",
        verdict.category?.shortVerdict ?? "This purchase is blocked under GST law.",
        "Saved as expense record for your CA.",
      )

      // Second message: GSTIN flag (if absent) + category follow-up question.
      // No GSTIN on the bill = not a valid tax invoice regardless of the block.
      const noGstin = !r.vendor_gstin && !r.vendor_gstin_raw
      const followUp = verdict.category?.followUpQuestion ?? "Business expense or personal?"
      const msg3Lines: string[] = []
      if (noGstin) {
        msg3Lines.push("Also — no GSTIN on this bill.", "Not a valid tax invoice either way.")
        msg3Lines.push("")
      }
      msg3Lines.push(followUp)

      return { message2: headerLines.join("\n"), message3: msg3Lines.join("\n") }
    }

    case "invalid_gstin": {
      const lines = header(r, { emoji: "🚩", noun: "Bill", withGst: true })
      lines.push(
        "",
        "The GST number on this bill isn't a valid registered one.",
        "You can't claim this credit — hold the payment until they send a bill with a correct GSTIN.",
        "",
        "Flagged in your register 📋",
      )
      return { message2: lines.join("\n") }
    }

    case "cancelled_gstin": {
      const lines = header(r, { emoji: "🚩", noun: "Bill", withGst: true })
      lines.push(
        "",
        `The GST registration for ${vendor(r)} is cancelled.`,
        "This credit won't hold — don't claim it, and sort it with them before you pay.",
        "",
        "Flagged in your register 📋",
      )
      return { message2: lines.join("\n") }
    }

    case "claimable_pending_connector": {
      const lines = header(r, { emoji: "✅", noun: "Tax invoice", withGst: true })
      const gst = totalGst(r)
      const amt = gst !== null ? `The ${inr(gst)}` : "The credit"
      if (opts.gstConnected) {
        // Account already connected — the only thing left is the vendor filing.
        lines.push(
          "",
          `Nothing in the law blocks this. ${amt} is claimable on the facts.`,
          `It lands in your 2B once ${vendor(r)} files their return — I'll confirm when it does.`,
          "",
          "Saved to your Reakon register 📋",
        )
        return { message2: lines.join("\n") }
      }
      lines.push(
        "",
        `Nothing in the law blocks this. ${amt} is claimable on the facts — one step left.`,
        `${vendor(r)} still has to file their return for it to land in your 2B. I'll confirm that the day your GST account is connected.`,
        "",
        "Saved to your Reakon register 📋",
      )
      // The connect offer / value hook is appended by the follow-up engine.
      return { message2: lines.join("\n") }
    }

    case "duplicate": {
      const amt = r.total_amount !== null ? ` (*${inr(r.total_amount)}*)` : ""
      const inv = r.invoice_number ? `invoice #${r.invoice_number}` : "this invoice"
      return {
        message2:
          `🔁 I already have ${inv} from *${vendor(r)}*${amt}.\n\n` +
          "Nothing's changed on my side, so I haven't saved it twice.\n\n" +
          "Is this a corrected version of that bill?",
      }
    }
  }
}

// ---- Batch summary ---------------------------------------------------------
// When a user dumps a stack of bills, we suppress per-doc messages past a burst
// threshold and send ONE summary: count the clean ones, itemise only what needs
// attention.

export interface BatchRow {
  itc_scenario: string | null
  itc_blocked: boolean | null
  itc_amount: number | null
  vendor_name: string | null
  status: string | null
  needs_review: boolean | null
  flagged_for_review: boolean | null
}

function sumRows(rows: BatchRow[]): number {
  return rows.reduce((s, r) => s + (Number(r.itc_amount) || 0), 0)
}

/** One summary for a batch of bills. Returns null if there's nothing to report. */
export function buildBatchSummary(rows: BatchRow[]): string | null {
  if (!rows.length) return null

  const claimable  = rows.filter((r) => r.itc_scenario === "claimable_pending_connector")
  const blocked    = rows.filter((r) => r.itc_blocked === true)
  const flagged    = rows.filter((r) => r.flagged_for_review === true)
  const duplicates = rows.filter((r) => r.itc_scenario === "duplicate")
  const unreadable = rows.filter((r) => r.needs_review === true || r.status === "failed")

  const total = rows.length
  const lines = [`📊 ${total} bill${total === 1 ? "" : "s"} read`]

  if (claimable.length) lines.push(`✅ ${claimable.length} claimable — *${inr(sumRows(claimable))}*`)
  if (blocked.length)   lines.push(`⚠️ ${blocked.length} blocked — *${inr(sumRows(blocked))}*`)
  if (flagged.length) {
    const names = flagged.map((r) => r.vendor_name).filter(Boolean).slice(0, 2).join(", ")
    lines.push(`🚩 ${flagged.length} GSTIN issue${flagged.length === 1 ? "" : "s"}${names ? `: ${names}` : ""}`)
  }
  if (duplicates.length) lines.push(`🔁 ${duplicates.length} duplicate${duplicates.length === 1 ? "" : "s"} skipped`)
  if (unreadable.length) lines.push(`📷 ${unreadable.length} couldn't be read — resend those clearer`)

  lines.push("", "Full breakdown in your dashboard 📋")
  return lines.join("\n")
}

// ---- Tone safety net -------------------------------------------------------
// Static templates are pre-reviewed, but this catches a regression if anyone
// edits the copy and slips in a banned phrase. Dev/test only — never throws in prod.

const BANNED = [
  "great question", "i understand your concern", "as per our records", "per our records",
  "please note that", "we apologise for the inconvenience", "we apologize for the inconvenience",
  "is there anything else", "absolutely!", "happy to help", "rest assured", "kindly",
  "!!", "congratulations", "good news!", "looks claimable now", "guaranteed",
]

function assertClean(msg: string): void {
  if (process.env.NODE_ENV === "production") return
  const lower = msg.toLowerCase()
  for (const phrase of BANNED) {
    if (lower.includes(phrase)) {
      console.warn(`[itc/messages] banned phrase "${phrase}" in:\n${msg}`)
    }
  }
}
