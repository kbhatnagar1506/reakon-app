import { GoogleGenAI, Type } from "@google/genai"
import { checkArithmetic } from "@/lib/extract-validate"

// export const runtime = "nodejs" required in all consuming routes.
//
// Auth — two supported modes, picked at runtime:
//   1. API key (GEMINI_API_KEY)  → Gemini Developer API. Simplest; one env var,
//      works the same locally and on Heroku. This is the default when set.
//   2. Vertex AI via ADC         → used when no API key is present. Resolves
//      Application Default Credentials from `gcloud auth application-default
//      login` (local) or GOOGLE_APPLICATION_CREDENTIALS_JSON / a key file
//      (server). Draws down the GCP Cloud credits.

let _client: GoogleGenAI | null = null
function client(): GoogleGenAI {
  if (_client) return _client

  const apiKey = process.env.GEMINI_API_KEY
  if (apiKey) {
    // Developer API mode — no project/location needed.
    _client = new GoogleGenAI({ apiKey })
    return _client
  }

  // Vertex AI mode (ADC). On Heroku, pass the service-account JSON inline via
  // GOOGLE_APPLICATION_CREDENTIALS_JSON; locally, ADC is picked up automatically.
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

const MODEL          = process.env.GEMINI_MODEL ?? "gemini-2.5-flash"
const MODEL_FALLBACK = process.env.GEMINI_MODEL_FALLBACK ?? "gemini-2.5-pro"

// Gemini reads these natively as vision input — no separate OCR step.
const VISION_MIMES = new Set([
  "application/pdf",
  "image/jpeg", "image/png", "image/webp",
])
// TIFF isn't a Gemini-supported inline type; the others (office docs) need a
// different parser. We surface these as "unsupported" so the caller can flag
// the doc for manual review rather than silently dropping it.

export type LineItem = {
  description: string | null
  hsn_sac: string | null
  quantity: number | null
  unit_price: number | null
  taxable_value: number | null
  gst_rate: number | null
}

export type ExtractionFields = {
  document_type: "tax_invoice" | "bill_of_supply" | "credit_note" | "debit_note" | "receipt" | "utility_bill" | "other"
  vendor_name: string | null
  vendor_gstin: string | null
  /** The supplier GSTIN exactly as printed (pre-normalization). A non-null raw with a
   *  null normalized vendor_gstin means a malformed/fake number on the bill. */
  vendor_gstin_raw: string | null
  vendor_address: string | null
  /** Supplier contact printed on the invoice — feeds the vendor recovery loop. */
  vendor_phone: string | null
  vendor_email: string | null
  buyer_name: string | null
  buyer_gstin: string | null
  invoice_number: string | null
  invoice_date: string | null      // YYYY-MM-DD
  place_of_supply: string | null
  line_items: LineItem[]
  taxable_amount: number | null
  cgst_amount: number | null
  sgst_amount: number | null
  igst_amount: number | null
  cess_amount: number | null
  total_amount: number | null
  currency: string
  /** True only when the invoice itself says tax is payable under reverse charge (RCM). */
  reverse_charge: boolean
  confidence: number               // 0..1, model self-reported
}

export type ExtractionResult = ExtractionFields & {
  direction: "purchase" | "sales" | "unknown"
  needs_review: boolean
  /** Why needs_review is true (e.g. "low_confidence:0.42", "no_total"). null when fine. For logs. */
  review_reason: string | null
  model: string
}

// ---- Structured-output schema (Vertex enforces this shape) ----------------
const lineItemSchema = {
  type: Type.OBJECT,
  properties: {
    description:   { type: Type.STRING, nullable: true },
    hsn_sac:       { type: Type.STRING, nullable: true },
    quantity:      { type: Type.NUMBER, nullable: true },
    unit_price:    { type: Type.NUMBER, nullable: true },
    taxable_value: { type: Type.NUMBER, nullable: true },
    gst_rate:      { type: Type.NUMBER, nullable: true },
  },
}

const invoiceSchema = {
  type: Type.OBJECT,
  properties: {
    document_type: {
      type: Type.STRING,
      enum: ["tax_invoice", "bill_of_supply", "credit_note", "debit_note", "receipt", "utility_bill", "other"],
    },
    vendor_name:     { type: Type.STRING, nullable: true },
    vendor_gstin:    { type: Type.STRING, nullable: true },
    vendor_address:  { type: Type.STRING, nullable: true },
    vendor_phone:    { type: Type.STRING, nullable: true },
    vendor_email:    { type: Type.STRING, nullable: true },
    buyer_name:      { type: Type.STRING, nullable: true },
    buyer_gstin:     { type: Type.STRING, nullable: true },
    invoice_number:  { type: Type.STRING, nullable: true },
    invoice_date:    { type: Type.STRING, nullable: true },
    place_of_supply: { type: Type.STRING, nullable: true },
    line_items:      { type: Type.ARRAY, items: lineItemSchema },
    taxable_amount:  { type: Type.NUMBER, nullable: true },
    cgst_amount:     { type: Type.NUMBER, nullable: true },
    sgst_amount:     { type: Type.NUMBER, nullable: true },
    igst_amount:     { type: Type.NUMBER, nullable: true },
    cess_amount:     { type: Type.NUMBER, nullable: true },
    total_amount:    { type: Type.NUMBER, nullable: true },
    currency:        { type: Type.STRING },
    reverse_charge:  { type: Type.BOOLEAN },
    confidence:      { type: Type.NUMBER },
  },
  required: ["document_type", "currency", "confidence", "line_items"],
  propertyOrdering: [
    "document_type", "vendor_name", "vendor_gstin", "vendor_address",
    "vendor_phone", "vendor_email",
    "buyer_name", "buyer_gstin", "invoice_number", "invoice_date",
    "place_of_supply", "line_items", "taxable_amount", "cgst_amount",
    "sgst_amount", "igst_amount", "cess_amount", "total_amount",
    "currency", "reverse_charge", "confidence",
  ],
}

// A single file may hold ONE invoice or SEVERAL distinct invoices (a batch scan /
// a multi-invoice PDF). The model returns one entry per invoice under `documents`
// — length 1 for the overwhelmingly common single-bill case.
const responseSchema = {
  type: Type.OBJECT,
  properties: {
    documents: { type: Type.ARRAY, items: invoiceSchema },
  },
  required: ["documents"],
}

const SYSTEM_PROMPT = `You are an expert at reading Indian GST tax documents (invoices, bills, credit/debit notes, receipts).
A single file may contain ONE invoice or SEVERAL genuinely distinct invoices (e.g. a batch scan, or several invoices in one PDF). Return one entry per invoice under "documents", and extract every field accurately from each.

Rules:
- ONE invoice vs MANY: create separate entries ONLY for genuinely DISTINCT invoices — different invoice numbers, or clearly separate invoice documents. A single invoice that spans multiple pages, or has many line items across pages under the SAME invoice number, is ONE invoice — do NOT split it. Never emit the same invoice as more than one entry. When in doubt, treat it as ONE invoice. (Splitting one invoice in two would double-count the tax — never do it.)
- GSTIN is a 15-character code: 2 digits (state) + 5 letters + 4 digits + 1 letter + 1 alphanumeric + "Z" + 1 alphanumeric. Read it character by character; do not guess. Use null if no clear GSTIN is present.
- There are usually TWO parties: the supplier/vendor (who issued it) and the buyer/recipient ("Bill To"). Map each GSTIN to the correct party. Do not swap them.
- document_type: "tax_invoice" for a GST tax invoice, "bill_of_supply" for non-taxable/composition supply, "credit_note"/"debit_note" if the document says so, "receipt" for a simple payment receipt, "utility_bill" for electricity/telecom/etc., else "other".
- Amounts are numbers without currency symbols or thousands separators (e.g. 11800.00, not "₹11,800").
- invoice_date must be YYYY-MM-DD. Convert from DD/MM/YYYY or any Indian format.
- taxable_amount is the total taxable value before tax. cgst/sgst/igst/cess are the tax amounts. total_amount is the final invoice total (grand total / amount payable).
- For intra-state supply you'll see CGST + SGST; for inter-state you'll see IGST. Leave the others null.
- vendor_gstin: read the SUPPLIER's GSTIN exactly as printed, character by character, even if it looks malformed or fails the format — do not "fix" it and do not blank it out just because it looks wrong. Use null only when no supplier GSTIN is printed at all.
- vendor_phone / vendor_email: the SUPPLIER's contact phone (digits only, with country code if shown) and email, if printed anywhere on the invoice (header, footer, "Contact"). These belong to the supplier/vendor, NOT the buyer. Use null if not printed.
- reverse_charge: true ONLY if the document explicitly indicates tax is payable under reverse charge (e.g. "Tax payable under reverse charge: Yes", "RCM applicable", reverse-charge note). Otherwise false.
- confidence: your 0..1 confidence in the overall extraction. Be honest — use < 0.6 for blurry, partial, cropped, or hard-to-read documents.
- Use null for any field genuinely not present on the document. Never invent values.`

function coerceNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,₹\s]/g, ""))
  return Number.isFinite(n) ? n : null
}

function normGstin(v: string | null): string | null {
  if (!v) return null
  const g = v.toUpperCase().replace(/[^0-9A-Z]/g, "")
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(g) ? g : null
}

function deriveDirection(
  userGstin: string | null,
  vendorGstin: string | null,
  buyerGstin: string | null
): "purchase" | "sales" | "unknown" {
  const u = normGstin(userGstin)
  if (!u) return "unknown"
  if (normGstin(buyerGstin) === u) return "purchase"   // someone billed us → input/ITC
  if (normGstin(vendorGstin) === u) return "sales"     // we issued it → output
  return "unknown"
}

export class UnsupportedDocumentError extends Error {}

/**
 * Run the single-call Gemini extraction on a document's raw bytes.
 * Throws UnsupportedDocumentError for types Gemini can't read inline
 * (TIFF, office docs) so the caller can flag for manual review.
 */
export async function extractDocument(opts: {
  bytes: Uint8Array
  mimeType: string
  userGstin?: string | null
}): Promise<ExtractionResult[]> {
  const { bytes, mimeType, userGstin } = opts

  if (!VISION_MIMES.has(mimeType)) {
    throw new UnsupportedDocumentError(`Gemini cannot read ${mimeType} inline`)
  }

  const base64 = Buffer.from(bytes).toString("base64")
  const contents = [
    { inlineData: { mimeType, data: base64 } },
    { text: "Extract every distinct invoice in this file as JSON — one entry per invoice under `documents`." },
  ]

  const config = {
    systemInstruction: SYSTEM_PROMPT,
    responseMimeType: "application/json",
    responseSchema,
    temperature: 0,
  }

  let raw: string | undefined
  let usedModel = MODEL
  try {
    const res = await client().models.generateContent({ model: MODEL, contents, config })
    raw = res.text
  } catch (err) {
    // Retry once on the stronger model — covers transient errors and hard scans.
    console.error(`[gemini] ${MODEL} failed, retrying on ${MODEL_FALLBACK}:`, err)
    usedModel = MODEL_FALLBACK
    const res = await client().models.generateContent({ model: MODEL_FALLBACK, contents, config })
    raw = res.text
  }

  if (!raw) throw new Error("Gemini returned no content")

  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("Gemini returned non-JSON output")
  }

  // Schema returns { documents: [...] }. Be defensive: accept a bare single-invoice
  // object too, and never return zero rows — a blank/junk scan still gets one
  // needs_review row so the document is recorded, not silently dropped.
  const rawInvoices = Array.isArray(parsed.documents)
    ? (parsed.documents as Record<string, unknown>[])
    : looksLikeInvoice(parsed) ? [parsed] : []
  const invoices = rawInvoices.length ? rawInvoices : [{}]

  const results = invoices.map((inv) => mapInvoice(inv ?? {}, userGstin ?? null, usedModel))

  console.log(
    `[gemini] extracted mime=${mimeType} bytes=${bytes.length} model=${usedModel} bills=${results.length} ` +
    results.map((r, i) => `#${i}{type=${r.document_type},dir=${r.direction},conf=${r.confidence},nr=${r.needs_review}${r.review_reason ? `:${r.review_reason}` : ""}}`).join(" "),
  )

  return results
}

/** True if a parsed object looks like a bare single-invoice payload — a defensive
 *  fallback for when the model ignores the `documents` array wrapper. */
function looksLikeInvoice(o: Record<string, unknown> | null | undefined): boolean {
  return !!o && ("invoice_number" in o || "vendor_gstin" in o || "line_items" in o || "total_amount" in o || "document_type" in o)
}

/** Map one raw invoice object from Gemini into a validated ExtractionResult (field
 *  coercion + direction + needs_review). Run once per bill in a (possibly multi-
 *  invoice) file. */
function mapInvoice(parsed: Record<string, unknown>, userGstin: string | null, usedModel: string): ExtractionResult {
  const vendorGstinRaw =
    typeof parsed.vendor_gstin === "string" && parsed.vendor_gstin.trim()
      ? parsed.vendor_gstin.trim()
      : null

  const fields: ExtractionFields = {
    document_type: (parsed.document_type as ExtractionFields["document_type"]) ?? "other",
    vendor_name:     (parsed.vendor_name as string) ?? null,
    vendor_gstin:    normGstin((parsed.vendor_gstin as string) ?? null),
    vendor_gstin_raw: vendorGstinRaw,
    vendor_address:  (parsed.vendor_address as string) ?? null,
    vendor_phone:    (parsed.vendor_phone as string) ?? null,
    vendor_email:    (parsed.vendor_email as string) ?? null,
    buyer_name:      (parsed.buyer_name as string) ?? null,
    buyer_gstin:     normGstin((parsed.buyer_gstin as string) ?? null),
    invoice_number:  (parsed.invoice_number as string) ?? null,
    invoice_date:    (parsed.invoice_date as string) ?? null,
    place_of_supply: (parsed.place_of_supply as string) ?? null,
    line_items: Array.isArray(parsed.line_items)
      ? (parsed.line_items as Record<string, unknown>[]).map(li => ({
          description:   (li.description as string) ?? null,
          hsn_sac:       (li.hsn_sac as string) ?? null,
          quantity:      coerceNum(li.quantity),
          unit_price:    coerceNum(li.unit_price),
          taxable_value: coerceNum(li.taxable_value),
          gst_rate:      coerceNum(li.gst_rate),
        }))
      : [],
    taxable_amount: coerceNum(parsed.taxable_amount),
    cgst_amount:    coerceNum(parsed.cgst_amount),
    sgst_amount:    coerceNum(parsed.sgst_amount),
    igst_amount:    coerceNum(parsed.igst_amount),
    cess_amount:    coerceNum(parsed.cess_amount),
    total_amount:   coerceNum(parsed.total_amount),
    currency:       (parsed.currency as string) ?? "INR",
    reverse_charge: parsed.reverse_charge === true,
    confidence:     coerceNum(parsed.confidence) ?? 0,
  }

  const direction = deriveDirection(userGstin, fields.vendor_gstin, fields.buyer_gstin)

  // needs_review gates the "couldn't read it — resend" message, so it must mean the
  // OCR is genuinely untrustworthy, NOT merely ambiguous. Ambiguous direction / a
  // missing invoice number are handled downstream (unknown → treated as purchase +
  // a follow-up). arithmetic_mismatch: taxable+taxes ≠ total beyond tolerance.
  const arithmetic = checkArithmetic(fields)
  const review_reason =
    fields.confidence < 0.65 ? `low_confidence:${fields.confidence}` :
    fields.total_amount === null ? "no_total" :
    !arithmetic.ok ? arithmetic.reason :
    null
  const needs_review = review_reason !== null

  return { ...fields, direction, needs_review, review_reason, model: usedModel }
}

export { normGstin }

// ── AI invoice matching (reconciliation tier 3) ──────────────────────────────
// Invoked ONLY when deterministic + fuzzy matching find no confident match.
// Decides whether a purchase bill corresponds to one of a small set of candidate
// GSTR-2B/2A invoices (filed by the supplier). Conservative by design: prefers
// no_match / unsure over a wrong match. `confidence` is INTERNAL (logged) — never
// surfaced to the user as a score; the UI conveys confidence through visibility.

export interface AiMatchCandidate {
  id: string                  // opaque id the caller maps back to its 2B/2A invoice
  supplierGstin: string | null
  supplierName?: string | null
  invoiceNumber: string | null
  invoiceDate: string | null  // any format — Gemini handles the comparison
  taxable: number | null
  tax: number | null
}

export interface AiMatchBill {
  vendorGstin: string | null
  vendorName?: string | null
  invoiceNumber: string | null
  invoiceDate: string | null
  taxable: number | null
  tax: number | null
  total: number | null
}

export type AiMatchVerdict = "matched" | "no_match" | "unsure"
export type AiMatchConfidence = "high" | "medium" | "low"

export interface AiMatchResult {
  matchedCandidateId: string | null
  verdict: AiMatchVerdict
  confidence: AiMatchConfidence
  reasoning: string
  model: string
}

const aiMatchSchema = {
  type: Type.OBJECT,
  properties: {
    matched_candidate_id: { type: Type.STRING, nullable: true },
    verdict:    { type: Type.STRING, enum: ["matched", "no_match", "unsure"] },
    confidence: { type: Type.STRING, enum: ["high", "medium", "low"] },
    reasoning:  { type: Type.STRING },
  },
  required: ["verdict", "confidence", "reasoning"],
}

const AI_MATCH_SYSTEM = `You reconcile a business's PURCHASE BILL against candidate invoices the government recorded in their GSTR-2B/2A (i.e. invoices the SUPPLIER filed). Decide whether the bill and exactly ONE candidate are THE SAME real-world invoice.

They ARE the same invoice if they describe the same supplier and document, allowing for: invoice-number formatting/OCR differences (separators, prefixes, leading zeros, case), minor rounding in amounts (a few rupees), and different date formats for the same date.

They are NOT the same if the supplier GSTIN differs, the taxable/tax values differ by more than rounding, or they are clearly different documents.

Rules:
- Be CONSERVATIVE. Return verdict "matched" only if you are genuinely confident it is the same invoice; in reasoning, name which fields align.
- If no candidate is the same invoice, return "no_match" (the supplier likely hasn't filed it).
- If genuinely ambiguous (a plausible candidate, but number/values don't clearly line up), return "unsure" — a human will check.
- "confidence" reflects how sure you are of your verdict. NEVER invent a match to be helpful.
- "matched_candidate_id" must be one of the provided candidate ids when verdict is "matched"; otherwise null.`

export async function matchInvoiceAI(bill: AiMatchBill, candidates: AiMatchCandidate[]): Promise<AiMatchResult> {
  const contents = [{
    text: `BILL and CANDIDATES (JSON):\n${JSON.stringify({ bill, candidates }, null, 2)}\n\nReturn the match verdict as JSON.`,
  }]
  const config = {
    systemInstruction: AI_MATCH_SYSTEM,
    responseMimeType: "application/json",
    responseSchema: aiMatchSchema,
    temperature: 0,
  }

  let raw: string | undefined
  let usedModel = MODEL
  try {
    const res = await client().models.generateContent({ model: MODEL, contents, config })
    raw = res.text
  } catch (err) {
    console.error(`[gemini/match] ${MODEL} failed, retrying on ${MODEL_FALLBACK}:`, err)
    usedModel = MODEL_FALLBACK
    const res = await client().models.generateContent({ model: MODEL_FALLBACK, contents, config })
    raw = res.text
  }
  if (!raw) throw new Error("Gemini match returned no content")

  let parsed: Record<string, unknown>
  try { parsed = JSON.parse(raw) } catch { throw new Error("Gemini match returned non-JSON output") }

  let verdict = (["matched", "no_match", "unsure"].includes(parsed.verdict as string) ? parsed.verdict : "unsure") as AiMatchVerdict
  const confidence = (["high", "medium", "low"].includes(parsed.confidence as string) ? parsed.confidence : "low") as AiMatchConfidence
  let matchedCandidateId = typeof parsed.matched_candidate_id === "string" ? parsed.matched_candidate_id : null

  // Safety guards: an id only counts on a "matched" verdict, and it must be a real
  // candidate. A "matched" verdict with no valid id is downgraded to "unsure" — never
  // let a hallucinated id become a silent match.
  if (verdict !== "matched") matchedCandidateId = null
  else if (!matchedCandidateId || !candidates.some((c) => c.id === matchedCandidateId)) { matchedCandidateId = null; verdict = "unsure" }

  console.log(`[gemini/match] model=${usedModel} verdict=${verdict} conf=${confidence} candidates=${candidates.length} matched=${matchedCandidateId ?? "none"}`)
  return {
    matchedCandidateId,
    verdict,
    confidence,
    reasoning: typeof parsed.reasoning === "string" ? parsed.reasoning : "",
    model: usedModel,
  }
}

// ── Vendor reply classification (recovery loop) ─────────────────────────────
export type VendorReplyIntent = "filed" | "will_file" | "dispute" | "other"
export interface VendorReplyClass {
  intent: VendorReplyIntent
  summary: string
}

/** Classify a supplier's free-text reply to a GST filing reminder. STOP/opt-out
 *  is handled deterministically by the caller — this only reads content. */
export async function classifyVendorReply(text: string): Promise<VendorReplyClass> {
  const prompt =
    `A supplier received a WhatsApp message saying one of their invoices isn't showing in their buyer's GSTR-2B (usually because their GSTR-1 isn't filed). Classify the supplier's reply.\n\n` +
    `REPLY: "${text}"\n\n` +
    `intent: "filed" (already filed / done / submitted), "will_file" (will file soon / by a date / in progress), "dispute" (wrong invoice, not theirs, paid in cash, disagree), or "other" (unclear / unrelated).\n` +
    `summary: one short, neutral sentence paraphrasing the reply for the buyer.`
  const schema = {
    type: Type.OBJECT,
    properties: {
      intent: { type: Type.STRING, enum: ["filed", "will_file", "dispute", "other"] },
      summary: { type: Type.STRING },
    },
    required: ["intent", "summary"],
  }
  try {
    const res = await client().models.generateContent({
      model: MODEL,
      contents: [{ text: prompt }],
      config: { responseMimeType: "application/json", responseSchema: schema, temperature: 0 },
    })
    const p = JSON.parse(res.text ?? "{}") as Partial<VendorReplyClass>
    return { intent: (p.intent as VendorReplyIntent) ?? "other", summary: p.summary ?? "" }
  } catch (e) {
    console.error("[classifyVendorReply]", e)
    return { intent: "other", summary: "" }
  }
}
