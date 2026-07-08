// One-directional Tally XML export: Reakon → Tally, PURCHASE vouchers only.
//
// Pure module — NO side effects, NO I/O. Given reconciled purchase bills it produces
// Tally-importable XML in ACCOUNTING-voucher (non-inventory) mode: the ledger MASTERS
// (one party per supplier + purchase + input-GST ledgers) followed by the purchase
// VOUCHERS. Import-into-Tally only; no reverse path, no two-way sync.
//
// Built to the format verified by the tally-xml-research workflow, with its
// adversarial findings applied — the three that would corrupt a CA's books:
//   • REMOTEID on every voucher → a re-sync ALTERs in place instead of DUPLICATING.
//   • A party ledger master for EVERY supplier → no "Ledger does not exist" / skipped
//     voucher when a new vendor appears.
//   • A Round Off leg absorbs sub-paisa GST-split drift → never "Debit and Credit not
//     equal".
//
// Sign convention (Tally's counter-intuitive wire rule — matches a real Tally export;
// isolated in `dp()` so it can be flipped in ONE place if a target build differs):
//   DEBIT  → AMOUNT negative, ISDEEMEDPOSITIVE=Yes
//   CREDIT → AMOUNT positive, ISDEEMEDPOSITIVE=No
// For a purchase: party (Sundry Creditor) is CREDITED the invoice total; the purchase
// (taxable) ledger + each input-tax ledger are DEBITED. Signed amounts net to 0.00.
//
// KNOWN v1 SCOPE: Accounting Voucher View with plain input-GST legs — books the money
// + ITC to the right ledgers. Full GSTR-return classification in Tally may need the
// purchase ledger to carry GST config / invoice-view HSN; that's a later pass.
//
// ⚠️ MUST be validated against the target CA's actual Tally version before production —
//    a malformed import that corrupts a CA's books is unrecoverable.

export interface TallyPurchaseVoucher {
  invoiceNo: string
  dateISO: string
  vendorName: string
  vendorGstin?: string | null
  vendorState?: string | null
  taxable: number
  igst: number
  cgst: number
  sgst: number
  cess: number
  /** Invoice grand total (party payable). Defaults to taxable + all taxes. */
  total?: number
}

export interface TallyExportOptions {
  /** Target company (whose books). Included as SVCURRENTCOMPANY; omitted if blank —
   *  Tally then posts into the currently-open company (safe for a solo user, risky on
   *  a CA's multi-company Tally, so the CA flow always passes it). */
  companyName?: string
  purchaseLedger?: string
  /** "Create" (default) or "Alter" for an idempotent re-sync keyed on REMOTEID. */
  action?: "Create" | "Alter"
  /** Emit the ledger-masters envelope before the vouchers envelope (default true). */
  includeMasters?: boolean
}

const LN = { cgst: "Input CGST", sgst: "Input SGST", igst: "Input IGST", cess: "Input Cess", roundOff: "Round Off" }

// ── helpers ───────────────────────────────────────────────────────────
/** XML-escape the five specials so one bad name can't abort the whole envelope. */
export function xmlEscape(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;")
}
function r2(n: number): number { return Math.round((Number(n) || 0) * 100) / 100 }
function amt(n: number): string { const v = r2(n); return (v === 0 ? 0 : v).toFixed(2) }
/** Tally's rule: a debit (negative amount) is "deemed positive"; a credit isn't. */
function dp(signed: number): "Yes" | "No" { return signed < 0 ? "Yes" : "No" }

/** ISO / DD-MM-YYYY / DD-MM-YYYY / YYYYMMDD → Tally's YYYYMMDD (only locale-safe form). */
export function toTallyDate(s: string | null | undefined): string {
  const t = (s ?? "").trim()
  if (!t) return ""
  let m = /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(t); if (m) return `${m[1]}${m[2]}${m[3]}`
  m = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec(t); if (m) return `${m[3]}${m[2]}${m[1]}`
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(t); if (m) return `${m[1]}${m[2]}${m[3]}`
  return ""
}

/** Stable idempotency key so a re-sync ALTERs instead of duplicating. */
function remoteId(company: string, v: TallyPurchaseVoucher): string {
  const key = `${company}|${v.vendorGstin || v.vendorName}|${v.invoiceNo}`
  return "REAKON-" + key.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)
}

/** One <ALLLEDGERENTRIES.LIST> leg; `signed` carries the sign convention. */
function leg(name: string, signed: number, opts: { isParty?: boolean; billRef?: string } = {}): string {
  const bill = opts.isParty && opts.billRef
    ? `<BILLALLOCATIONS.LIST><NAME>${xmlEscape(opts.billRef)}</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>${amt(signed)}</AMOUNT></BILLALLOCATIONS.LIST>`
    : ""
  return (
    `<ALLLEDGERENTRIES.LIST>` +
    `<LEDGERNAME>${xmlEscape(name)}</LEDGERNAME>` +
    `<ISDEEMEDPOSITIVE>${dp(signed)}</ISDEEMEDPOSITIVE>` +
    (opts.isParty ? `<ISPARTYLEDGER>Yes</ISPARTYLEDGER>` : "") +
    `<AMOUNT>${amt(signed)}</AMOUNT>` + bill +
    `</ALLLEDGERENTRIES.LIST>`
  )
}

function envelope(id: "Vouchers" | "All Masters", company: string, inner: string): string {
  const svc = company.trim() ? `<SVCURRENTCOMPANY>${xmlEscape(company.trim())}</SVCURRENTCOMPANY>` : ""
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<ENVELOPE>` +
    `<HEADER><VERSION>1</VERSION><TALLYREQUEST>Import</TALLYREQUEST><TYPE>Data</TYPE><ID>${id}</ID></HEADER>` +
    `<BODY><DESC><STATICVARIABLES>${svc}</STATICVARIABLES></DESC><DATA>` +
    `<TALLYMESSAGE xmlns:UDF="TallyUDF">${inner}</TALLYMESSAGE>` +
    `</DATA></BODY></ENVELOPE>`
  )
}

// ── masters ───────────────────────────────────────────────────────────
function partyMaster(v: TallyPurchaseVoucher): string {
  const name = (v.vendorName ?? "").trim() || (v.vendorGstin ?? "").trim() || "Unknown Supplier"
  const gst = v.vendorGstin
    ? `<GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE><PARTYGSTIN>${xmlEscape(v.vendorGstin)}</PARTYGSTIN>` +
      (v.vendorState ? `<LEDSTATENAME>${xmlEscape(v.vendorState)}</LEDSTATENAME>` : "") +
      `<LEDGSTREGDETAILS.LIST><GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE>` +
      (v.vendorState ? `<STATE>${xmlEscape(v.vendorState)}</STATE>` : "") +
      `<GSTIN>${xmlEscape(v.vendorGstin)}</GSTIN></LEDGSTREGDETAILS.LIST>`
    : ""
  return `<LEDGER NAME="${xmlEscape(name)}" ACTION="Create"><NAME.LIST><NAME>${xmlEscape(name)}</NAME></NAME.LIST><PARENT>Sundry Creditors</PARENT><ISBILLWISEON>Yes</ISBILLWISEON><COUNTRYNAME>India</COUNTRYNAME>${gst}</LEDGER>`
}
function taxMaster(name: string, dutyHead: string): string {
  return `<LEDGER NAME="${xmlEscape(name)}" ACTION="Create"><NAME.LIST><NAME>${xmlEscape(name)}</NAME></NAME.LIST><PARENT>Duties &amp; Taxes</PARENT><TAXTYPE>GST</TAXTYPE><GSTDUTYHEAD>${xmlEscape(dutyHead)}</GSTDUTYHEAD></LEDGER>`
}
function plainMaster(name: string, parent: string): string {
  return `<LEDGER NAME="${xmlEscape(name)}" ACTION="Create"><NAME.LIST><NAME>${xmlEscape(name)}</NAME></NAME.LIST><PARENT>${xmlEscape(parent)}</PARENT></LEDGER>`
}

/** Masters envelope: one party per unique supplier + purchase/GST/round-off ledgers. */
export function buildTallyMastersXml(vouchers: TallyPurchaseVoucher[], opts: TallyExportOptions = {}): string {
  const purchase = (opts.purchaseLedger ?? "").trim() || "Purchase (Reakon Import)"
  const parties = new Map<string, TallyPurchaseVoucher>()
  for (const v of vouchers ?? []) {
    const k = ((v.vendorGstin || v.vendorName || "").toUpperCase().trim()) || "UNKNOWN"
    if (!parties.has(k)) parties.set(k, v)
  }
  const inner = [
    ...[...parties.values()].map(partyMaster),
    plainMaster(purchase, "Purchase Accounts"),
    taxMaster(LN.cgst, "Central Tax"), taxMaster(LN.sgst, "State Tax"),
    taxMaster(LN.igst, "Integrated Tax"), taxMaster(LN.cess, "Cess"),
    plainMaster(LN.roundOff, "Indirect Expenses"),
  ].join("")
  return envelope("All Masters", opts.companyName ?? "", inner)
}

// ── vouchers ──────────────────────────────────────────────────────────
function buildVoucher(v: TallyPurchaseVoucher, opts: TallyExportOptions): string {
  const purchase = (opts.purchaseLedger ?? "").trim() || "Purchase (Reakon Import)"
  const action = opts.action ?? "Create"
  const taxable = r2(v.taxable), igst = r2(v.igst), cgst = r2(v.cgst), sgst = r2(v.sgst), cess = r2(v.cess)
  const total = v.total != null ? r2(v.total) : r2(taxable + igst + cgst + sgst + cess)
  const vendorName = (v.vendorName ?? "").trim() || (v.vendorGstin ?? "").trim() || "Unknown Supplier"
  const invoiceNo = (v.invoiceNo ?? "").trim()
  const date = toTallyDate(v.dateISO)

  const legs: string[] = []
  legs.push(leg(vendorName, +total, { isParty: true, billRef: invoiceNo }))   // party CREDIT
  legs.push(leg(purchase, -taxable))                                          // purchase DEBIT
  if (igst !== 0) legs.push(leg(LN.igst, -igst))                              // inter-state
  else { if (cgst !== 0) legs.push(leg(LN.cgst, -cgst)); if (sgst !== 0) legs.push(leg(LN.sgst, -sgst)) }
  if (cess !== 0) legs.push(leg(LN.cess, -cess))

  // Round Off absorbs drift so the voucher nets to 0.00 exactly.
  const debited = taxable + (igst !== 0 ? igst : cgst + sgst) + cess
  const residual = r2(total - debited)
  if (Math.abs(residual) >= 0.01) legs.push(leg(LN.roundOff, -residual))

  // Safety net: after round-off the signed legs MUST net to 0.
  const net = r2(total - taxable - (igst !== 0 ? igst : cgst + sgst) - cess - (Math.abs(residual) >= 0.01 ? residual : 0))
  if (net !== 0) throw new Error(`Tally voucher "${invoiceNo}" (${vendorName}) does not balance: net ${net.toFixed(2)}`)

  const gstin = v.vendorGstin ? `<PARTYGSTIN>${xmlEscape(v.vendorGstin)}</PARTYGSTIN>` : ""
  const pos = v.vendorState ? `<PLACEOFSUPPLY>${xmlEscape(v.vendorState)}</PLACEOFSUPPLY>` : ""
  return (
    `<VOUCHER VCHTYPE="Purchase" ACTION="${action}" OBJVIEW="Accounting Voucher View" REMOTEID="${xmlEscape(remoteId(opts.companyName ?? "", v))}">` +
    `<DATE>${xmlEscape(date)}</DATE><EFFECTIVEDATE>${xmlEscape(date)}</EFFECTIVEDATE>` +
    `<VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>` +
    `<REFERENCE>${xmlEscape(invoiceNo)}</REFERENCE><REFERENCEDATE>${xmlEscape(date)}</REFERENCEDATE>` +
    `<PARTYLEDGERNAME>${xmlEscape(vendorName)}</PARTYLEDGERNAME><PARTYNAME>${xmlEscape(vendorName)}</PARTYNAME>` +
    gstin + pos +
    `<PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW><ISINVOICE>No</ISINVOICE>` +
    `<NARRATION>Reakon: 2B-reconciled purchase ${xmlEscape(invoiceNo)}</NARRATION>` +
    legs.join("") +
    `</VOUCHER>`
  )
}

/** Vouchers envelope. Run the masters pass first (buildTallyMastersXml). */
export function buildTallyVouchersXml(vouchers: TallyPurchaseVoucher[], opts: TallyExportOptions = {}): string {
  const inner = (vouchers ?? []).map((v) => buildVoucher(v, opts)).join("")
  return envelope("Vouchers", opts.companyName ?? "", inner)
}

/**
 * Full export: the masters envelope then the vouchers envelope (import in that order).
 * `includeMasters=false` returns vouchers only. Throws if any voucher can't balance.
 */
export function buildTallyPurchaseXml(vouchers: TallyPurchaseVoucher[], opts: TallyExportOptions = {}): string {
  const vouchersXml = buildTallyVouchersXml(vouchers, opts)
  if (opts.includeMasters === false) return vouchersXml
  return buildTallyMastersXml(vouchers, opts) + "\n" + vouchersXml
}
