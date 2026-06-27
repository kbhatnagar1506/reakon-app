// Proactive ITC decision engine (Tier 1 — extraction-layer, no reconciliation).
//
// Runs on every purchase document the moment Gemini extraction returns, BEFORE
// Message 2 goes out, so the user gets the ITC verdict without ever asking.
//
// SCOPE: this answers ONLY "is ITC blocked by law (CGST s.17(5))" plus an
// optional live "is the vendor GSTIN valid/active" check. It does NOT answer
// "is the credit available" (did the vendor file GSTR-1 / does it show in 2B) —
// that needs the connected GST account and is deferred honestly in the copy.
//
// S.17(5) CLASSIFICATION: uses a Gemini Flash call with structured output so the
// model can read all available signals — vendor name, line-item descriptions, HSN/SAC
// codes, and document context — and make a holistic judgment. This catches cases the
// rule engine can't (e.g. "HAR HAR MAHADEV RESTAURANT" with no SAC code on the bill).
// The BLOCKED_CATEGORIES table is passed verbatim into the prompt as the legal source
// of truth so the model cannot hallucinate new categories.

import { GoogleGenAI, Type } from "@google/genai"
import type { ExtractionResult } from "@/lib/gemini"
import type { GstinStatus } from "@/lib/gst/types"

// ── Gemini client (same pattern as lib/gemini.ts) ───────────────────────────
let _ai: GoogleGenAI | null = null
function ai(): GoogleGenAI {
  if (_ai) return _ai
  const apiKey = process.env.GEMINI_API_KEY
  if (apiKey) { _ai = new GoogleGenAI({ apiKey }); return _ai }
  const credJson = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON
  _ai = new GoogleGenAI({
    vertexai: true,
    project: process.env.GOOGLE_CLOUD_PROJECT,
    location: process.env.GOOGLE_CLOUD_LOCATION ?? "us-central1",
    googleAuthOptions: credJson ? { credentials: JSON.parse(credJson) } : undefined,
  })
  return _ai
}
const ITC_MODEL = process.env.GEMINI_MODEL ?? "gemini-2.5-flash"

export interface BlockedCategory {
  key: string
  /** Human display label. */
  label: string
  /** CGST Act sub-clause — internal only, never shown to users. */
  section: string
  /** HSN/SAC prefixes — passed to the LLM as reference context. */
  hsnPrefixes: string[]
  /** Advisory keywords — passed to the LLM as reference context. */
  keywords: string[]
  /**
   * Tight, definitive one-liner for Message 2. ≤8 words. No "normally", no hedges.
   * Written as a fact, not a warning.
   */
  shortVerdict: string
  /** Long-form verdict with the "unless …" carve-out — kept for the LLM prompt context. */
  verdict: string
  /** Category-specific follow-up question for Message 3. */
  followUpQuestion: string
  /** The statutory exception, internal reference / future tiers. */
  exception: string
}

// The 14 verified categories. Only those with non-empty hsnPrefixes can hard-block.
export const BLOCKED_CATEGORIES: BlockedCategory[] = [
  {
    key: "motor_vehicles",
    label: "Motor vehicles for passenger transport",
    section: "17(5)(a)",
    hsnPrefixes: ["8703", "8711"], // cars/passenger vehicles, motorcycles. NEVER 8704 (goods) or 8702 (>=10-seat bus).
    keywords: ["car", "motor car", "passenger vehicle", "two wheeler", "two-wheeler", "motorcycle", "scooter", "suv", "sedan", "hatchback", "moped", "ex-showroom"],
    shortVerdict: "Vehicle purchases are blocked under GST law.",
    verdict: "You usually cannot claim the GST on buying a car or two-wheeler unless your business is selling vehicles, ferrying passengers, or running a driving school.",
    followUpQuestion: "Business vehicle or personal use?",
    exception: "Allowed if used for further supply of such vehicles, transport of passengers, or driving training; vehicles with approved seating capacity > 13 (incl. driver) are not blocked at all.",
  },
  {
    key: "vessels_aircraft",
    label: "Vessels and aircraft",
    section: "17(5)(aa)",
    hsnPrefixes: ["8802", "8903"], // aircraft/helicopters, yachts/pleasure boats. 8901 (cargo vessels) dropped — goods-transport carve-out makes it advisory.
    keywords: ["aircraft", "aeroplane", "helicopter", "yacht", "vessel", "boat", "ship", "jet"],
    shortVerdict: "Aircraft and vessel purchases are blocked under GST law.",
    verdict: "GST on buying an aircraft or a boat is not claimable unless that asset is itself used to run a transport, charter, or training business.",
    followUpQuestion: "Business asset or personal use?",
    exception: "Allowed if used for further supply, transport of passengers, navigation/flying training, or transportation of goods.",
  },
  {
    key: "vehicle_insurance_repair",
    label: "Insurance, servicing & repair of blocked vehicles",
    section: "17(5)(ab)",
    hsnPrefixes: ["998714"], // maintenance/repair of motor vehicles — precise. Broad general-insurance 997136 dropped (over-blocks eligible fire/marine/property insurance); motor insurance left to advisory.
    keywords: ["car insurance", "vehicle insurance", "motor insurance", "servicing", "car service", "periodic service", "denting", "painting"],
    shortVerdict: "Vehicle repair and insurance are blocked under GST law.",
    verdict: "The GST on servicing or repairing a car whose own GST you couldn't claim is equally not claimable.",
    followUpQuestion: "Which vehicle is this for?",
    exception: "Allowed where the underlying vehicle/vessel/aircraft is itself eligible, or where the supplier is in the business of such vehicles/insurance.",
  },
  {
    key: "food_beverage",
    label: "Food, beverages & catering",
    section: "17(5)(b)(i)",
    hsnPrefixes: ["9963"], // restaurant/hotel-F&B/outdoor-catering SERVICES. Goods chapters 2106/2202 and trade 9962 REMOVED — food goods for resale are fully eligible.
    keywords: ["restaurant", "outdoor catering", "catering", "meals", "lunch", "dinner", "snacks", "canteen", "banquet", "refreshments", "tiffin", "sweets", "dhaba", "cafe", "café", "hotel", "bhavan", "bhojanalaya", "bhojnalay", "mess", "eatery", "food court", "idli", "dosa", "vada", "udupi", "darshini", "sagar", "biryani", "thali", "chaat", "bakery", "confectionery", "mithai", "namkeen", "ice cream", "juice", "tea stall", "coffee"],
    shortVerdict: "Restaurant bills are blocked under GST law.",
    verdict: "GST on restaurant meals, food and catering for your business is not claimable unless you are in the food business yourself or the law forces you to provide it to staff.",
    followUpQuestion: "Business meal or personal?",
    exception: "Allowed where used to make an outward taxable supply of the same category, as part of a taxable composite/mixed supply, or where providing to employees is obligatory under law.",
  },
  {
    key: "beauty_wellness",
    label: "Beauty, cosmetic & wellness services",
    section: "17(5)(b)(i)",
    hsnPrefixes: ["999721", "999722"], // hairdressing/beauty, physical well-being/spa. Broad 99972 REMOVED — it overlaps fitness 999723 and would mis-apply the resale exception to a gym.
    keywords: ["beauty treatment", "salon", "spa", "cosmetic surgery", "plastic surgery", "facial", "grooming", "makeup", "hairdressing", "massage"],
    shortVerdict: "Salon and spa bills are blocked under GST law.",
    verdict: "GST on salon, spa, beauty or cosmetic-surgery services is not claimable unless your own business provides those very services.",
    followUpQuestion: "Business expense or personal?",
    exception: "Allowed only where used to make an outward taxable supply of the same category. The resale carve-out does NOT extend to club/fitness memberships (those are 17(5)(b)(ii)).",
  },
  {
    key: "health_services",
    label: "Health & medical services",
    section: "17(5)(b)(i)",
    hsnPrefixes: [], // Broad 9993 REMOVED — most healthcare is GST-EXEMPT (no tax to block); keyword/context-led advisory only. The block genuinely bites on taxable cosmetic/plastic surgery.
    keywords: ["cosmetic surgery", "plastic surgery", "health treatment", "beauty clinic"],
    shortVerdict: "Health service ITC is blocked under GST law.",
    verdict: "GST charged on health or cosmetic-surgery services is not claimable for your business, and most genuine healthcare is exempt anyway.",
    followUpQuestion: "Business expense or personal?",
    exception: "Allowed only where used to make an outward taxable supply of the same category; exempt healthcare has no tax to claim in the first place.",
  },
  {
    key: "club_fitness_membership",
    label: "Club, health & fitness centre membership",
    section: "17(5)(b)(ii)",
    hsnPrefixes: ["999723"], // physical well-being incl. health club & fitness centre — the only precise blocked code. 99979/999791 (membership orgs) REMOVED — trade/professional bodies are NOT blocked.
    keywords: ["club membership", "gym", "health centre", "fitness centre", "health and fitness", "sports club", "country club", "wellness club"],
    shortVerdict: "Club and gym memberships are blocked under GST law.",
    verdict: "GST on club, gym or health-and-fitness memberships is not claimable unless a law specifically requires you to provide it to your employees.",
    followUpQuestion: "Employee benefit or personal membership?",
    exception: "No same-category resale carve-out; allowed only where providing the membership to an employee is obligatory under law.",
  },
  {
    key: "employee_insurance_ltc",
    label: "Employee life/health insurance & travel benefits",
    section: "17(5)(b)(i) & (iii)",
    hsnPrefixes: ["997133", "998555"], // life insurance, travel arrangement. 997132 (accident & HEALTH incl. eligible business policies) and broad 9971/9985 left to advisory to avoid over-blocking eligible insurances.
    keywords: ["life insurance", "health insurance", "mediclaim", "group insurance", "employee insurance", "leave travel concession", "ltc", "home travel concession", "travel benefit", "group mediclaim"],
    shortVerdict: "Employee insurance and travel benefits are blocked under GST law.",
    verdict: "GST on staff life or health insurance and leave-travel perks is not claimable unless the law obliges you to provide them.",
    followUpQuestion: "Is this mandated by law or voluntary?",
    exception: "Allowed where providing such insurance/travel benefit to employees is obligatory for the employer under any law in force.",
  },
  {
    key: "works_contract_immovable",
    label: "Works contract for immovable property",
    section: "17(5)(c)",
    hsnPrefixes: ["99541", "99542"], // building / civil-engineering construction services. Bare 9954 left off the hard set (shared with own-account (d)); the specific sub-headings hard-block, keywords stay advisory.
    keywords: ["works contract", "construction", "civil work", "building work", "contractor", "renovation", "alteration", "repair of building", "fit-out", "interior work"],
    shortVerdict: "Works contract for own premises is blocked under GST law.",
    verdict: "GST a contractor charges you to construct or renovate your own building is not claimable unless you are reselling that construction work or it is for plant and machinery.",
    followUpQuestion: "Is this for your own premises or a client project?",
    exception: "Allowed where used for further supply of works-contract service, or where it relates to plant & machinery rather than a building/civil structure.",
  },
  {
    key: "construction_own_account",
    label: "Construction of immovable property on own account",
    section: "17(5)(d)",
    hsnPrefixes: [], // Goods chapters 2523/6810/7308 (cement/steel/concrete) DEMOTED to advisory — a dealer/manufacturer buying them has fully eligible ITC; only blocked when capitalised to own-account immovable property.
    keywords: ["cement", "steel", "tmt bars", "bricks", "rmc", "ready mix concrete", "construction material", "building materials", "construction of factory", "construction of office", "own account construction", "capitalised to building"],
    shortVerdict: "Construction materials for own premises are blocked under GST law.",
    verdict: "GST on cement, steel and other goods you use to build your own factory, shop or office is not claimable, though items for plant and machinery are fine.",
    followUpQuestion: "Is this going into your own building or a client project?",
    exception: "Allowed for construction of plant & machinery, or where not capitalised to immovable property; materials bought for resale or as manufacturing inputs are NOT blocked.",
  },
  {
    key: "personal_consumption",
    label: "Goods or services for personal consumption",
    section: "17(5)(g)",
    hsnPrefixes: [], // no reliable HSN signature — advisory/context only.
    keywords: ["personal use", "household", "private", "domestic", "non-business", "proprietor personal"],
    shortVerdict: "Personal purchases are blocked under GST law.",
    verdict: "GST on anything bought for your own personal or household use, not for the business, is never claimable.",
    followUpQuestion: "Business use or personal?",
    exception: "Allowed only to the extent actually used for business; the personal-use portion is permanently blocked.",
  },
  {
    key: "lost_stolen_gifts_samples",
    label: "Goods lost, stolen, destroyed, gifted or free samples",
    section: "17(5)(h)",
    hsnPrefixes: [], // detect via line-item wording, advisory only.
    keywords: ["free sample", "free gift", "complimentary", "promotional", "giveaway", "write off", "written off", "destroyed", "damaged stock", "stolen", "scrapped", "obsolete stock"],
    shortVerdict: "Lost, gifted or written-off goods — ITC must be reversed.",
    verdict: "If goods are lost, stolen, destroyed, written off, or given away as gifts or free samples, the GST originally paid on them has to be reversed.",
    followUpQuestion: "Were these goods already claimed in a previous return?",
    exception: "No statutory exception. Buy-one-get-one and on-invoice trade discounts are not 'free gifts' and stay eligible.",
  },
  {
    key: "composition_tax_paid",
    label: "Tax paid under the composition scheme",
    section: "17(5)(e)",
    hsnPrefixes: [], // concerns the RECIPIENT being a composition dealer — never inferred from an inbound document.
    keywords: [],
    shortVerdict: "Composition scheme tax cannot be claimed as ITC.",
    verdict: "If you yourself are under the composition scheme, the lump-sum tax you pay can never be taken as input credit.",
    followUpQuestion: "Are you filing under the composition scheme?",
    exception: "No exception. Distinct from receiving a bill of supply FROM a composition dealer (see the composition scenario).",
  },
  {
    key: "csr",
    label: "CSR (Corporate Social Responsibility) expenditure",
    section: "17(5)(fa)",
    hsnPrefixes: [], // no HSN signature — advisory/context only.
    keywords: ["csr", "corporate social responsibility", "csr activity", "csr donation", "csr project"],
    shortVerdict: "CSR expenditure is blocked under GST law.",
    verdict: "GST on anything bought to carry out your mandatory CSR activities is not claimable.",
    followUpQuestion: "Is this a mandatory CSR activity or voluntary?",
    exception: "No exception (inserted by Finance Act 2023, effective 01-10-2023).",
  },
]

export type ItcScenario =
  | "sales_receipt"               // we issued it — output tax, no ITC question
  | "composition"                 // bill of supply / no GST charged
  | "reverse_charge"              // RCM — claimable only after self-payment
  | "blocked"                     // s.17(5) blocked by law
  | "invalid_gstin"               // a GSTIN was printed but isn't valid/registered
  | "cancelled_gstin"             // vendor's registration is cancelled/suspended
  | "claimable_pending_connector" // nothing blocks it; final 2B confirmation needs the connector
  | "duplicate"                   // same invoice already on file

export interface ItcVerdict {
  scenario: ItcScenario
  /** Set when scenario === "blocked". */
  category?: BlockedCategory
  /** The line HSN that triggered the block, for logging. */
  matchedHsn?: string | null
  /** Advisory category keys — informational only. */
  advisory: string[]
  /** One-sentence reasoning from the LLM classifier (logged, not shown to user). */
  llmReasoning?: string
}

// ── LLM s.17(5) classifier ──────────────────────────────────────────────────

const itcCheckSchema = {
  type: Type.OBJECT,
  properties: {
    is_blocked:   { type: Type.BOOLEAN },
    category_key: { type: Type.STRING, nullable: true },
    confidence:   { type: Type.STRING, enum: ["high", "medium", "low"] },
    reasoning:    { type: Type.STRING },
  },
  required: ["is_blocked", "confidence", "reasoning"],
}

interface LlmItcResult {
  is_blocked: boolean
  category_key: string | null
  confidence: "high" | "medium" | "low"
  reasoning: string
}

function buildCategoryRef(): string {
  return BLOCKED_CATEGORIES.map((c) =>
    `• [${c.key}] ${c.label} (${c.section})\n  HSN/SAC prefixes: ${c.hsnPrefixes.join(", ") || "none"}\n  Keywords: ${c.keywords.join(", ") || "none"}\n  Verdict: ${c.verdict}\n  Exception: ${c.exception}`
  ).join("\n\n")
}

function buildDocSummary(r: ExtractionResult): string {
  const lines: string[] = [
    `Vendor name: ${r.vendor_name ?? "unknown"}`,
    `Document type: ${r.document_type ?? "unknown"}`,
  ]
  if (r.line_items?.length) {
    lines.push("Line items:")
    for (const li of r.line_items) {
      lines.push(`  - ${li.description ?? "—"}${li.hsn_sac ? ` [HSN/SAC: ${li.hsn_sac}]` : ""}`)
    }
  }
  return lines.join("\n")
}

async function llmItcCheck(r: ExtractionResult): Promise<LlmItcResult> {
  const prompt =
    `You are a GST ITC analyst for Indian businesses. Determine if Input Tax Credit is BLOCKED under Section 17(5) of the CGST Act for the document below.\n\n` +
    `BLOCKED CATEGORIES (source of truth — do not invent others):\n${buildCategoryRef()}\n\n` +
    `DOCUMENT:\n${buildDocSummary(r)}\n\n` +
    `RULES:\n` +
    `- The vendor name is STRONG evidence. "HAR HAR MAHADEV RESTAURANT" is unambiguously a restaurant → food_beverage blocked.\n` +
    `- HSN/SAC codes confirm but are not required — many Indian bills omit them.\n` +
    `- Food GOODS bought for resale (packaged products, beverages sold in a shop) are NOT blocked — only food SERVICES (restaurants, caterers) are.\n` +
    `- INDIAN NAMING CONVENTION: in India "Hotel", "Bhavan", "Bhojanalaya", "Palace", "Sagar", "Udupi", "Darshini", "Mess" on a food/meal bill almost always means a RESTAURANT/eatery, NOT lodging. Treat such a vendor as food_beverage blocked (confidence high) UNLESS the bill has explicit room / stay / accommodation / lodging / night charges — only then is it eligible hotel accommodation.\n` +
    `- Regional Indian food names denote a food service → food_beverage blocked: idli, dosa, vada, sambar, uttapam, thali, biryani, tiffin, chaat, mithai/sweets, bakery, namkeen, juice/tea/coffee stall, food court, canteen. A vendor named e.g. "AHM IDLI" or "Sri Krishna Dosa" is a restaurant.\n` +
    `- Construction materials (cement, steel) are NOT blocked when bought by a trader or manufacturer — only when capitalised into own-account immovable property.\n` +
    `- If you are uncertain, prefer is_blocked: false with confidence: low.\n` +
    `- Set confidence: high only when the block is clear-cut (restaurant vendor, explicit SAC 9963, etc.).`

  try {
    const res = await ai().models.generateContent({
      model: ITC_MODEL,
      contents: [{ text: prompt }],
      config: {
        responseMimeType: "application/json",
        responseSchema: itcCheckSchema,
        temperature: 0,
      },
    })
    const parsed = JSON.parse(res.text ?? "{}") as LlmItcResult
    return {
      is_blocked:   parsed.is_blocked   ?? false,
      category_key: parsed.category_key ?? null,
      confidence:   parsed.confidence   ?? "low",
      reasoning:    parsed.reasoning    ?? "",
    }
  } catch (e) {
    // Fail-open: don't block ITC on an LLM error
    console.error("[itc/engine] llmItcCheck error:", e)
    return { is_blocked: false, category_key: null, confidence: "low", reasoning: "llm_error" }
  }
}

const CANCELLED_STATUSES: GstinStatus[] = ["Cancelled", "Inactive", "Suspended"]

/**
 * Classify a document into exactly one ITC scenario.
 *
 * Non-17(5) checks (sales receipt, composition, RCM, duplicate, GSTIN validity)
 * are rule-based and fast. The s.17(5) blocked-credit check uses a Gemini Flash
 * call so it can reason holistically from vendor name + line items + context,
 * not just HSN prefixes that are often missing from Indian receipts.
 */
export async function classifyItc(
  r: ExtractionResult,
  opts: {
    isDuplicate?: boolean
    /** Live GSTIN registration lookup. MUST be fail-safe (resolve "Unknown" on error). */
    checkGstinStatus?: (gstin: string) => Promise<GstinStatus>
  } = {},
): Promise<ItcVerdict> {
  if (opts.isDuplicate) return { scenario: "duplicate", advisory: [] }

  // Sales (we issued it): output tax, no ITC question to answer.
  if (r.direction === "sales") return { scenario: "sales_receipt", advisory: [] }

  // A bill of supply means no GST was charged (composition dealer or exempt supply).
  if (r.document_type === "bill_of_supply") return { scenario: "composition", advisory: [] }

  // Reverse charge: recipient pays the tax; ITC only after self-payment.
  if (r.reverse_charge) return { scenario: "reverse_charge", advisory: [] }

  // s.17(5) blocked-credit check — LLM makes the call with full context.
  const llm = await llmItcCheck(r)
  console.log(`[itc/engine] llm check: blocked=${llm.is_blocked} cat=${llm.category_key} conf=${llm.confidence} — ${llm.reasoning}`)
  if (llm.is_blocked && llm.confidence !== "low") {
    const category = BLOCKED_CATEGORIES.find((c) => c.key === llm.category_key) ?? null
    return {
      scenario: "blocked",
      category: category ?? undefined,
      matchedHsn: null,
      advisory: [],
      llmReasoning: llm.reasoning,
    }
  }

  // Vendor GSTIN quality check. vendor_gstin is the normalized (valid-format) value;
  // vendor_gstin_raw is what was printed — present raw + no valid normalized form
  // means a malformed/fake number on the bill.
  if (!r.vendor_gstin && r.vendor_gstin_raw) {
    return { scenario: "invalid_gstin", advisory: [] }
  }
  if (r.vendor_gstin && opts.checkGstinStatus) {
    const status = await opts.checkGstinStatus(r.vendor_gstin)
    if (CANCELLED_STATUSES.includes(status)) {
      return { scenario: "cancelled_gstin", advisory: [] }
    }
  }

  // Nothing blocks it; final confirmation (vendor filed GSTR-1 / appears in 2B)
  // needs the connected GST account.
  return { scenario: "claimable_pending_connector", advisory: [] }
}
