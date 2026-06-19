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
// LEGAL TABLE PROVENANCE: the BLOCKED_CATEGORIES below were produced by a design
// pass and then ADVERSARIALLY VERIFIED by a GST-practitioner review that removed
// several over-broad HSN prefixes which would have wrongly stripped legitimate
// ITC (food GOODS 2106/2202, all-of-healthcare 9993, cement/steel chapters,
// trade-association memberships, broad general-insurance/financial codes).
//
// MATCHER RULE (load-bearing): a category HARD-BLOCKS a line only when the line's
// hsn_sac startsWith one of that category's hsnPrefixes. The prefixes were
// deliberately narrowed to precise blocked SERVICE/asset codes. A keyword-only
// match is ADVISORY ("possible block — confirm") and never changes the headline
// verdict, because keywords like "repair"/"insurance"/"construction" also hit
// fully-eligible purchases. Categories with empty hsnPrefixes therefore never
// auto-block (personal use, gifts/write-offs, CSR, own composition) — by design.

import type { ExtractionResult } from "@/lib/gemini"
import type { GstinStatus } from "@/lib/gst/types"

export interface BlockedCategory {
  key: string
  /** Human display label. */
  label: string
  /** CGST Act sub-clause — internal only, never shown to users. */
  section: string
  /** Precise HSN/SAC prefixes that HARD-block (startsWith match). May be empty. */
  hsnPrefixes: string[]
  /** Advisory keywords — soft signal only, never a hard block on their own. */
  keywords: string[]
  /** Plain-English one-liner shown to the user; already contains the "unless …" carve-out. */
  verdict: string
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
    verdict: "You usually cannot claim the GST on buying a car or two-wheeler unless your business is selling vehicles, ferrying passengers, or running a driving school.",
    exception: "Allowed if used for further supply of such vehicles, transport of passengers, or driving training; vehicles with approved seating capacity > 13 (incl. driver) are not blocked at all.",
  },
  {
    key: "vessels_aircraft",
    label: "Vessels and aircraft",
    section: "17(5)(aa)",
    hsnPrefixes: ["8802", "8903"], // aircraft/helicopters, yachts/pleasure boats. 8901 (cargo vessels) dropped — goods-transport carve-out makes it advisory.
    keywords: ["aircraft", "aeroplane", "helicopter", "yacht", "vessel", "boat", "ship", "jet"],
    verdict: "GST on buying an aircraft or a boat is not claimable unless that asset is itself used to run a transport, charter, or training business.",
    exception: "Allowed if used for further supply, transport of passengers, navigation/flying training, or transportation of goods.",
  },
  {
    key: "vehicle_insurance_repair",
    label: "Insurance, servicing & repair of blocked vehicles",
    section: "17(5)(ab)",
    hsnPrefixes: ["998714"], // maintenance/repair of motor vehicles — precise. Broad general-insurance 997136 dropped (over-blocks eligible fire/marine/property insurance); motor insurance left to advisory.
    keywords: ["car insurance", "vehicle insurance", "motor insurance", "servicing", "car service", "periodic service", "denting", "painting"],
    verdict: "The GST on servicing or repairing a car whose own GST you couldn't claim is equally not claimable.",
    exception: "Allowed where the underlying vehicle/vessel/aircraft is itself eligible, or where the supplier is in the business of such vehicles/insurance.",
  },
  {
    key: "food_beverage",
    label: "Food, beverages & catering",
    section: "17(5)(b)(i)",
    hsnPrefixes: ["9963"], // restaurant/hotel-F&B/outdoor-catering SERVICES. Goods chapters 2106/2202 and trade 9962 REMOVED — food goods for resale are fully eligible.
    keywords: ["restaurant", "outdoor catering", "catering", "meals", "lunch", "dinner", "snacks", "canteen", "banquet", "refreshments", "tiffin", "sweets"],
    verdict: "GST on restaurant meals, food and catering for your business is normally not claimable unless you are in the food business yourself or the law forces you to provide it to staff.",
    exception: "Allowed where used to make an outward taxable supply of the same category, as part of a taxable composite/mixed supply, or where providing to employees is obligatory under law.",
  },
  {
    key: "beauty_wellness",
    label: "Beauty, cosmetic & wellness services",
    section: "17(5)(b)(i)",
    hsnPrefixes: ["999721", "999722"], // hairdressing/beauty, physical well-being/spa. Broad 99972 REMOVED — it overlaps fitness 999723 and would mis-apply the resale exception to a gym.
    keywords: ["beauty treatment", "salon", "spa", "cosmetic surgery", "plastic surgery", "facial", "grooming", "makeup", "hairdressing", "massage"],
    verdict: "GST on salon, spa, beauty or cosmetic-surgery services is not claimable unless your own business provides those very services.",
    exception: "Allowed only where used to make an outward taxable supply of the same category. The resale carve-out does NOT extend to club/fitness memberships (those are 17(5)(b)(ii)).",
  },
  {
    key: "health_services",
    label: "Health & medical services",
    section: "17(5)(b)(i)",
    hsnPrefixes: [], // Broad 9993 REMOVED — most healthcare is GST-EXEMPT (no tax to block); keyword/context-led advisory only. The block genuinely bites on taxable cosmetic/plastic surgery.
    keywords: ["cosmetic surgery", "plastic surgery", "health treatment", "beauty clinic"],
    verdict: "GST charged on health or cosmetic-surgery services is not claimable for your business, and most genuine healthcare is exempt anyway.",
    exception: "Allowed only where used to make an outward taxable supply of the same category; exempt healthcare has no tax to claim in the first place.",
  },
  {
    key: "club_fitness_membership",
    label: "Club, health & fitness centre membership",
    section: "17(5)(b)(ii)",
    hsnPrefixes: ["999723"], // physical well-being incl. health club & fitness centre — the only precise blocked code. 99979/999791 (membership orgs) REMOVED — trade/professional bodies are NOT blocked.
    keywords: ["club membership", "gym", "health centre", "fitness centre", "health and fitness", "sports club", "country club", "wellness club"],
    verdict: "GST on club, gym or health-and-fitness memberships is not claimable unless a law specifically requires you to provide it to your employees.",
    exception: "No same-category resale carve-out; allowed only where providing the membership to an employee is obligatory under law.",
  },
  {
    key: "employee_insurance_ltc",
    label: "Employee life/health insurance & travel benefits",
    section: "17(5)(b)(i) & (iii)",
    hsnPrefixes: ["997133", "998555"], // life insurance, travel arrangement. 997132 (accident & HEALTH incl. eligible business policies) and broad 9971/9985 left to advisory to avoid over-blocking eligible insurances.
    keywords: ["life insurance", "health insurance", "mediclaim", "group insurance", "employee insurance", "leave travel concession", "ltc", "home travel concession", "travel benefit", "group mediclaim"],
    verdict: "GST on staff life or health insurance and leave-travel perks is not claimable unless the law obliges you to provide them.",
    exception: "Allowed where providing such insurance/travel benefit to employees is obligatory for the employer under any law in force.",
  },
  {
    key: "works_contract_immovable",
    label: "Works contract for immovable property",
    section: "17(5)(c)",
    hsnPrefixes: ["99541", "99542"], // building / civil-engineering construction services. Bare 9954 left off the hard set (shared with own-account (d)); the specific sub-headings hard-block, keywords stay advisory.
    keywords: ["works contract", "construction", "civil work", "building work", "contractor", "renovation", "alteration", "repair of building", "fit-out", "interior work"],
    verdict: "GST a contractor charges you to construct or renovate your own building is not claimable unless you are reselling that construction work or it is for plant and machinery.",
    exception: "Allowed where used for further supply of works-contract service, or where it relates to plant & machinery rather than a building/civil structure.",
  },
  {
    key: "construction_own_account",
    label: "Construction of immovable property on own account",
    section: "17(5)(d)",
    hsnPrefixes: [], // Goods chapters 2523/6810/7308 (cement/steel/concrete) DEMOTED to advisory — a dealer/manufacturer buying them has fully eligible ITC; only blocked when capitalised to own-account immovable property.
    keywords: ["cement", "steel", "tmt bars", "bricks", "rmc", "ready mix concrete", "construction material", "building materials", "construction of factory", "construction of office", "own account construction", "capitalised to building"],
    verdict: "GST on cement, steel and other goods you use to build your own factory, shop or office is not claimable, though items for plant and machinery are fine.",
    exception: "Allowed for construction of plant & machinery, or where not capitalised to immovable property; materials bought for resale or as manufacturing inputs are NOT blocked.",
  },
  {
    key: "personal_consumption",
    label: "Goods or services for personal consumption",
    section: "17(5)(g)",
    hsnPrefixes: [], // no reliable HSN signature — advisory/context only.
    keywords: ["personal use", "household", "private", "domestic", "non-business", "proprietor personal"],
    verdict: "GST on anything bought for your own personal or household use, not for the business, is never claimable.",
    exception: "Allowed only to the extent actually used for business; the personal-use portion is permanently blocked.",
  },
  {
    key: "lost_stolen_gifts_samples",
    label: "Goods lost, stolen, destroyed, gifted or free samples",
    section: "17(5)(h)",
    hsnPrefixes: [], // detect via line-item wording, advisory only.
    keywords: ["free sample", "free gift", "complimentary", "promotional", "giveaway", "write off", "written off", "destroyed", "damaged stock", "stolen", "scrapped", "obsolete stock"],
    verdict: "If goods are lost, stolen, destroyed, written off, or given away as gifts or free samples, the GST originally paid on them has to be reversed.",
    exception: "No statutory exception. Buy-one-get-one and on-invoice trade discounts are not 'free gifts' and stay eligible.",
  },
  {
    key: "composition_tax_paid",
    label: "Tax paid under the composition scheme",
    section: "17(5)(e)",
    hsnPrefixes: [], // concerns the RECIPIENT being a composition dealer — never inferred from an inbound document.
    keywords: [],
    verdict: "If you yourself are under the composition scheme, the lump-sum tax you pay can never be taken as input credit.",
    exception: "No exception. Distinct from receiving a bill of supply FROM a composition dealer (see the composition scenario).",
  },
  {
    key: "csr",
    label: "CSR (Corporate Social Responsibility) expenditure",
    section: "17(5)(fa)",
    hsnPrefixes: [], // no HSN signature — advisory/context only.
    keywords: ["csr", "corporate social responsibility", "csr activity", "csr donation", "csr project"],
    verdict: "GST on anything bought to carry out your mandatory CSR activities is not claimable.",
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
  /** Advisory category keys (soft keyword signals) — informational, never blocking. */
  advisory: string[]
}

function norm(s: string | null | undefined): string {
  return (s ?? "").toLowerCase()
}

/** First HARD HSN-prefix hit across all line items. Returns the category + the matched code. */
function findHardBlock(r: ExtractionResult): { category: BlockedCategory; hsn: string } | null {
  for (const li of r.line_items ?? []) {
    const hsn = (li.hsn_sac ?? "").replace(/\s/g, "")
    if (!hsn) continue
    for (const cat of BLOCKED_CATEGORIES) {
      if (cat.hsnPrefixes.some((p) => hsn.startsWith(p))) {
        return { category: cat, hsn }
      }
    }
  }
  return null
}

/** Advisory (soft) keyword hits across line items + vendor name — informational only. */
function collectAdvisory(r: ExtractionResult): string[] {
  const haystack = [
    norm(r.vendor_name),
    ...(r.line_items ?? []).map((li) => norm(li.description)),
  ].join(" ")
  const hits = new Set<string>()
  for (const cat of BLOCKED_CATEGORIES) {
    if (cat.keywords.some((k) => haystack.includes(k))) hits.add(cat.key)
  }
  return [...hits]
}

const CANCELLED_STATUSES: GstinStatus[] = ["Cancelled", "Inactive", "Suspended"]

/**
 * Classify a document into exactly one ITC scenario. Pure except for the optional
 * injected GSTIN-status lookup, which is consulted ONLY when nothing else decides
 * the verdict (so blocked/composition/RCM docs never spend a network call).
 */
export async function classifyItc(
  r: ExtractionResult,
  opts: {
    isDuplicate?: boolean
    /** Live GSTIN registration lookup. MUST be fail-safe (resolve "Unknown" on error). */
    checkGstinStatus?: (gstin: string) => Promise<GstinStatus>
  } = {},
): Promise<ItcVerdict> {
  const advisory = collectAdvisory(r)

  if (opts.isDuplicate) return { scenario: "duplicate", advisory }

  // Sales (we issued it): output tax, no ITC question to answer.
  if (r.direction === "sales") return { scenario: "sales_receipt", advisory }

  // A bill of supply means no GST was charged (composition dealer or exempt supply).
  if (r.document_type === "bill_of_supply") return { scenario: "composition", advisory }

  // Reverse charge: recipient pays the tax; ITC only after self-payment.
  if (r.reverse_charge) return { scenario: "reverse_charge", advisory }

  // Blocked by law — high-confidence HSN match only.
  const hard = findHardBlock(r)
  if (hard) return { scenario: "blocked", category: hard.category, matchedHsn: hard.hsn, advisory }

  // Vendor GSTIN quality. vendor_gstin is the normalized (valid-format) value;
  // vendor_gstin_raw is what was printed — a present raw with no valid normalized
  // form means a malformed/fake number on the bill.
  if (!r.vendor_gstin && r.vendor_gstin_raw) {
    return { scenario: "invalid_gstin", advisory }
  }
  if (r.vendor_gstin && opts.checkGstinStatus) {
    const status = await opts.checkGstinStatus(r.vendor_gstin)
    if (CANCELLED_STATUSES.includes(status)) {
      return { scenario: "cancelled_gstin", advisory }
    }
  }

  // Nothing blocks it; the only thing left is the vendor actually filing — which
  // needs the connected GST account. Honest "looks claimable, one step left".
  return { scenario: "claimable_pending_connector", advisory }
}
