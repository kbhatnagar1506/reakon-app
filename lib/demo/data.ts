// ─────────────────────────────────────────────────────────────────────────────
// DEMO DATA — powers the public, no-login /demo dashboard embedded on the landing
// page. Everything here is a fictional business ("Veridian Supply Co."). NOTHING
// touches Supabase or any real account. One MONTHS source of truth drives every
// page so the headline figures reconcile across Overview, My GST and ITC Tracking.
//
// Reference date for the demo is 22 Jun 2026 → the latest fully-filed month is
// May 2026 (GSTR-1 due 11 Jun, 2B generated 14 Jun, 3B due 20 Jun — all past).
// ─────────────────────────────────────────────────────────────────────────────

import type { GstReturns, GstMonth, MonthInvoices, SalesInvoice, UploadInvoice } from "@/lib/gst/returns"
import type { CreditData, CreditInvoice, SupplierRollup, TrendPoint, CreditKpis, ImsStatus } from "@/lib/gst/invoices"
import type { CreditHistory, CreditMonth, FyDeadline } from "@/lib/gst/credit-history"
import type { DocRow, DocExtraction } from "@/lib/documents"
import type { ImsInbox, ImsInboxItem, ImsPortalStatus } from "@/lib/gst/ims"
import type { Live2a } from "@/lib/gst/sync2a"
import type { FilingStatus } from "@/lib/gst/periods"
import type { UnclaimedItc } from "@/lib/gst/unclaimed"
import type { ReconView } from "@/lib/gst/reconcile"
import type { VendorsView, VendorRow, VendorStatus } from "@/lib/gst/vendors"

// ── persona ───────────────────────────────────────────────────────────────────
export const demoUser = {
  name: "Aarav Shah",
  phone: "9820098200",
  email: "aarav@veridiansupply.in",
  role: "business_owner",
}
export const demoGstin = "27AAGCV1234M1Z8"
export const demoLegalName = "Veridian Supply Co."
const DEMO_SYNCED = "2026-06-22T03:05:00.000Z"

// ── one source of truth: 12 months, newest first ───────────────────────────────
type RawMonth = {
  period: string        // MMYYYY
  label: string         // "May 2026"
  short: string         // "May"
  fy: string            // "2025-26"
  g1Filed: boolean
  b3Filed: boolean
  sales: number         // GSTR-1 outward taxable
  outputTax: number     // GSTR-1 output tax
  records: number       // GSTR-1 total invoice count (incl. B2C)
  pur: number           // GSTR-2B purchase taxable
  itcAvail: number      // GSTR-2B ITC available
  itcUnavail: number    // GSTR-2B ITC blocked / unavailable
  docs: number          // GSTR-2B invoice count
  suppliers: number     // GSTR-2B distinct suppliers
  claimed: number       // GSTR-3B Table-4 ITC claimed
  b3Sales?: number      // GSTR-3B outward taxable, if it differs from GSTR-1 (mismatch)
}

// Underclaimed in Mar + Feb (₹29,600 + ₹25,800 = ₹55,400 recoverable). One GSTR-1
// vs 3B sales mismatch in Feb 2026 (the notice-risk showcase).
const RAW: RawMonth[] = [
  { period: "052026", label: "May 2026", short: "May", fy: "2026-27", g1Filed: true, b3Filed: true, sales: 2840000, outputTax: 511200, records: 64, pur: 1520000, itcAvail: 273600, itcUnavail: 12400, docs: 16, suppliers: 12, claimed: 273600 },
  { period: "042026", label: "Apr 2026", short: "Apr", fy: "2026-27", g1Filed: true, b3Filed: true, sales: 2610000, outputTax: 469800, records: 58, pur: 1395000, itcAvail: 251100, itcUnavail: 8900, docs: 14, suppliers: 11, claimed: 251100 },
  { period: "032026", label: "Mar 2026", short: "Mar", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 3180000, outputTax: 572400, records: 71, pur: 1720000, itcAvail: 309600, itcUnavail: 15200, docs: 18, suppliers: 13, claimed: 280000 },
  { period: "022026", label: "Feb 2026", short: "Feb", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 2430000, outputTax: 437400, records: 55, pur: 1310000, itcAvail: 235800, itcUnavail: 7600, docs: 13, suppliers: 10, claimed: 210000, b3Sales: 2210000 },
  { period: "012026", label: "Jan 2026", short: "Jan", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 2920000, outputTax: 525600, records: 66, pur: 1560000, itcAvail: 280800, itcUnavail: 9300, docs: 16, suppliers: 12, claimed: 280800 },
  { period: "122025", label: "Dec 2025", short: "Dec", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 3050000, outputTax: 549000, records: 69, pur: 1640000, itcAvail: 295200, itcUnavail: 11100, docs: 17, suppliers: 13, claimed: 295200 },
  { period: "112025", label: "Nov 2025", short: "Nov", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 2510000, outputTax: 451800, records: 57, pur: 1350000, itcAvail: 243000, itcUnavail: 6800, docs: 13, suppliers: 10, claimed: 243000 },
  { period: "102025", label: "Oct 2025", short: "Oct", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 2780000, outputTax: 500400, records: 62, pur: 1485000, itcAvail: 267300, itcUnavail: 10400, docs: 15, suppliers: 11, claimed: 267300 },
  { period: "092025", label: "Sep 2025", short: "Sep", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 2350000, outputTax: 423000, records: 53, pur: 1260000, itcAvail: 226800, itcUnavail: 5900, docs: 12, suppliers: 9, claimed: 226800 },
  { period: "082025", label: "Aug 2025", short: "Aug", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 2690000, outputTax: 484200, records: 60, pur: 1440000, itcAvail: 259200, itcUnavail: 9700, docs: 15, suppliers: 11, claimed: 259200 },
  { period: "072025", label: "Jul 2025", short: "Jul", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 2470000, outputTax: 444600, records: 56, pur: 1330000, itcAvail: 239400, itcUnavail: 7200, docs: 13, suppliers: 10, claimed: 239400 },
  { period: "062025", label: "Jun 2025", short: "Jun", fy: "2025-26", g1Filed: true, b3Filed: true, sales: 2560000, outputTax: 460800, records: 58, pur: 1375000, itcAvail: 247500, itcUnavail: 8100, docs: 14, suppliers: 11, claimed: 247500 },
]

function r2(n: number): number { return Math.round(n * 100) / 100 }
function periodKey(p: string): number { return Number(p.slice(2) + p.slice(0, 2)) }

// ── supplier / buyer pools (deterministic, no randomness) ───────────────────────
const SUPPLIERS: { name: string; gstin: string; state: string }[] = [
  { name: "Tata Steel Ltd", gstin: "27AAACT2727Q1ZW", state: "27" },
  { name: "Reliance Digital Retail", gstin: "27AABCR1234K1Z9", state: "27" },
  { name: "Asian Paints Ltd", gstin: "27AAACA1234N1Z2", state: "27" },
  { name: "Crompton Greaves", gstin: "27AAFCC8765P1Z4", state: "27" },
  { name: "Berger Logistics", gstin: "24AAECB4567L1Z8", state: "24" },
  { name: "Mahindra Steel Traders", gstin: "27AAGCM3344H1Z1", state: "27" },
  { name: "Godrej Interio", gstin: "27AAACG5678J1Z6", state: "27" },
  { name: "Havells India", gstin: "06AAACH1122F1Z3", state: "06" },
  { name: "Pidilite Industries", gstin: "27AAACP9090R1Z7", state: "27" },
  { name: "Finolex Cables", gstin: "27AAACF3210B1Z5", state: "27" },
  { name: "Blue Dart Express", gstin: "29AAACB2310M1ZX", state: "29" },
  { name: "Kirloskar Brothers", gstin: "27AAACK6655D1Z0", state: "27" },
  { name: "Supreme Industries", gstin: "27AAACS4488C1Z2", state: "27" },
  { name: "Bajaj Electricals", gstin: "27AAACB7799E1Z9", state: "27" },
  { name: "VIP Industries", gstin: "27AAACV1199G1Z4", state: "27" },
  { name: "Greenply Plywood", gstin: "19AABCG2255K1Z6", state: "19" },
  { name: "Astral Pipes", gstin: "24AAFCA8822L1Z1", state: "24" },
  { name: "Polycab Wires", gstin: "27AAFCP6611N1Z8", state: "27" },
  { name: "Cera Sanitaryware", gstin: "24AAACC3377P1Z2", state: "24" },
  { name: "Orient Electric", gstin: "27AAACO9933Q1Z5", state: "27" },
  { name: "Nilkamal Furniture", gstin: "27AAACN5511R1Z3", state: "27" },
  { name: "Symphony Coolers", gstin: "24AAACS7744T1Z7", state: "24" },
]

const BUYERS: { name: string; gstin: string; state: string }[] = [
  { name: "Metro Cash & Carry", gstin: "27AACCM1234A1Z5", state: "27" },
  { name: "DMart Avenue Supermarts", gstin: "27AACCA5678B1Z2", state: "27" },
  { name: "Croma Infiniti Retail", gstin: "29AABCI9012C1Z8", state: "29" },
  { name: "Spencer's Retail", gstin: "19AAACS3456D1Z4", state: "19" },
  { name: "Vijay Sales", gstin: "27AAFCV7890E1Z1", state: "27" },
  { name: "Lulu Hypermarket", gstin: "32AAACL2345F1Z7", state: "32" },
  { name: "Reliance Smart", gstin: "24AABCR6789G1Z3", state: "24" },
  { name: "More Megastore", gstin: "36AAACM0123H1Z9", state: "36" },
  { name: "Star Bazaar", gstin: "27AAGCS4567J1Z6", state: "27" },
  { name: "Big Bazaar Future", gstin: "06AABCB8901K1Z2", state: "06" },
  { name: "Pai International", gstin: "29AAFCP2345L1Z8", state: "29" },
  { name: "Sangeetha Mobiles", gstin: "33AAACS6789M1Z4", state: "33" },
  { name: "Kohinoor Electronics", gstin: "27AAACK0123N1Z1", state: "27" },
  { name: "Reliance Trends", gstin: "07AABCR4567P1Z7", state: "07" },
  { name: "Shoppers Stop", gstin: "27AAACS8901Q1Z3", state: "27" },
  { name: "Vishal Mega Mart", gstin: "09AAACV2345R1Z9", state: "09" },
]

const STATE_NAME: Record<string, string> = {
  "06": "Haryana", "07": "Delhi", "09": "Uttar Pradesh", "19": "West Bengal",
  "24": "Gujarat", "27": "Maharashtra", "29": "Karnataka", "32": "Kerala",
  "33": "Tamil Nadu", "36": "Telangana",
}

const WAVE = [1.0, 0.82, 1.18, 0.93, 1.07, 0.76, 1.24, 0.88, 1.12, 0.97]
const IMS_CYCLE: ImsStatus[] = ["accepted", "accepted", "accepted", "pending", "accepted", "no_action", "accepted", "rejected", "accepted", "pending"]

function pad2(n: number): string { return String(n).padStart(2, "0") }
function ddmmyyyy(period: string, day: number): string {
  return `${pad2(day)}-${period.slice(0, 2)}-${period.slice(2)}`
}
function dateKeyOf(period: string, day: number): number {
  return Number(period.slice(2) + period.slice(0, 2) + pad2(day))
}

// ── build per-period GSTR-2B purchase invoices (deterministic) ──────────────────
function buildPurchases(m: RawMonth): CreditInvoice[] {
  const out: CreditInvoice[] = []
  const totalTaxTarget = m.itcAvail + m.itcUnavail
  const avgTax = totalTaxTarget / m.docs
  // how many trailing invoices are "unavailable" so their tax ≈ itcUnavail
  const unavailCount = Math.max(1, Math.min(m.docs - 1, Math.round(m.itcUnavail / avgTax)))
  for (let j = 0; j < m.docs; j++) {
    const sup = SUPPLIERS[(periodKey(m.period) + j * 5) % m.suppliers]
    const inter = sup.state !== "27"
    const tax = Math.round((avgTax * WAVE[j % WAVE.length]) / 10) * 10
    const taxable = Math.round(tax / 0.18 / 10) * 10
    const igst = inter ? tax : 0
    const cgst = inter ? 0 : r2(tax / 2)
    const sgst = inter ? 0 : r2(tax / 2)
    const day = ((j * 3 + 2) % 26) + 1
    const avail = j < m.docs - unavailCount
    out.push({
      id: `${m.period}|${sup.gstin}|INV-${j + 1}`,
      period: m.period,
      periodLabel: m.label,
      supplierGstin: sup.gstin,
      supplierName: sup.name,
      invoiceNo: `${sup.name.split(" ")[0].toUpperCase().slice(0, 4)}/${m.period.slice(2)}/${pad2(j + 1)}`,
      invoiceDate: ddmmyyyy(m.period, day),
      dateKey: dateKeyOf(m.period, day),
      invoiceValue: r2(taxable + tax),
      taxable,
      igst, cgst, sgst, cess: 0,
      totalTax: r2(igst + cgst + sgst),
      itcAvailable: avail,
      itcReason: avail ? "" : "Supplier filed after the return period / POS mismatch",
      imsStatus: IMS_CYCLE[(j + periodKey(m.period)) % IMS_CYCLE.length],
      filedDate: ddmmyyyy(m.period, Math.min(28, day + 5)),
    })
  }
  return out.sort((a, b) => b.dateKey - a.dateKey || b.totalTax - a.totalTax)
}

// ── build per-period GSTR-1 B2B sales invoices (deterministic) ──────────────────
function buildSales(m: RawMonth): SalesInvoice[] {
  const out: SalesInvoice[] = []
  const n = Math.max(8, Math.round(m.records * 0.2)) // B2B subset of total records
  const b2bTaxable = Math.round(m.sales * 0.62)       // ~62% of sales is B2B
  const avgTaxable = b2bTaxable / n
  for (let j = 0; j < n; j++) {
    const buyer = BUYERS[(periodKey(m.period) + j * 3) % BUYERS.length]
    const inter = buyer.state !== "27"
    const taxable = Math.round((avgTaxable * WAVE[j % WAVE.length]) / 100) * 100
    const tax = Math.round(taxable * 0.18)
    const igst = inter ? tax : 0
    const cgst = inter ? 0 : r2(tax / 2)
    const sgst = inter ? 0 : r2(tax / 2)
    const day = ((j * 4 + 1) % 26) + 1
    out.push({
      id: `${m.period}|${buyer.gstin}|S-${j + 1}`,
      buyerGstin: buyer.gstin,
      invoiceNo: `VS/${m.period.slice(2)}-${m.period.slice(0, 2)}/${pad2(j + 1)}`,
      invoiceDate: ddmmyyyy(m.period, day),
      dateKey: dateKeyOf(m.period, day),
      placeOfSupply: `${buyer.state}-${STATE_NAME[buyer.state] ?? "—"}`,
      invoiceValue: r2(taxable + tax),
      taxable,
      igst, cgst, sgst, cess: 0,
      totalTax: r2(igst + cgst + sgst),
    })
  }
  return out.sort((a, b) => b.dateKey - a.dateKey || b.totalTax - a.totalTax)
}

const PURCHASES_BY_PERIOD: Record<string, CreditInvoice[]> = {}
const SALES_BY_PERIOD: Record<string, SalesInvoice[]> = {}
for (const m of RAW) {
  PURCHASES_BY_PERIOD[m.period] = buildPurchases(m)
  SALES_BY_PERIOD[m.period] = buildSales(m)
}

// ─────────────────────────────────────────────────────────────────────────────
// OVERVIEW (ItcOverviewSection `initial`)
// ─────────────────────────────────────────────────────────────────────────────
export const demoOverview = {
  periods: RAW.map((m) => ({
    rtnprd: m.period,
    label: m.label,
    supplierCount: m.suppliers,
    totalDocs: m.docs,
    totalTaxable: m.pur,
    itcAvailable: m.itcAvail,
    itcUnavailable: m.itcUnavail,
  })),
  totals: {
    months: RAW.length,
    docs: RAW.reduce((s, m) => s + m.docs, 0),
    taxable: RAW.reduce((s, m) => s + m.pur, 0),
    itcAvailable: RAW.reduce((s, m) => s + m.itcAvail, 0),
    itcUnavailable: RAW.reduce((s, m) => s + m.itcUnavail, 0),
  },
  latestPeriod: RAW[0].period,
}

// ─────────────────────────────────────────────────────────────────────────────
// MY GST (GstReturns)
// ─────────────────────────────────────────────────────────────────────────────
const RECON_TOL = 1
const gstMonths: GstMonth[] = RAW.map((m) => {
  const b3Sales = m.b3Sales ?? m.sales
  const diff = r2(m.sales - b3Sales)
  return {
    period: m.period,
    label: m.label,
    fy: m.fy,
    sales: { taxable: m.sales, tax: m.outputTax, records: m.records, filed: m.g1Filed },
    return3b: { outwardTaxable: b3Sales, outwardTax: m.outputTax, claimedItc: m.claimed, filed: m.b3Filed },
    purchases: { taxable: m.pur, itcAvailable: m.itcAvail, itcUnavailable: m.itcUnavail, docs: m.docs, suppliers: m.suppliers },
    recon: { comparable: true, taxableDiff: diff, match: Math.abs(diff) <= RECON_TOL },
  }
})

export const demoReturns: GstReturns = {
  months: gstMonths,
  totals: {
    salesTaxable: r2(RAW.reduce((s, m) => s + m.sales, 0)),
    outputTax: r2(RAW.reduce((s, m) => s + m.outputTax, 0)),
    itcAvailable: r2(RAW.reduce((s, m) => s + m.itcAvail, 0)),
    itcClaimed: r2(RAW.reduce((s, m) => s + m.claimed, 0)),
    // Per-period max(0, 2B available − 3B claimed) for FILED 3B periods within 16(4):
    // only Mar (₹29,600) and Feb (₹25,800) are underclaimed → ₹55,400.
    filedGapRecoverable: r2(RAW.reduce((s, m) => s + (m.b3Filed ? Math.max(0, m.itcAvail - m.claimed) : 0), 0)),
  },
  latest: gstMonths[0],
  filingsComplete: gstMonths.filter((m) => m.sales?.filed && m.return3b?.filed).length,
  filingsTracked: gstMonths.length,
  mismatches: gstMonths.filter((m) => m.recon?.comparable && !m.recon.match),
  lastSynced: DEMO_SYNCED,
}

// ─────────────────────────────────────────────────────────────────────────────
// MONTH DRILL-DOWN (Record<period, MonthInvoices>) — sales + purchases + uploads
// ─────────────────────────────────────────────────────────────────────────────
export const demoMonthInvoices: Record<string, MonthInvoices> = {}

// ─────────────────────────────────────────────────────────────────────────────
// DOCUMENTS (DocRow[]) — the WhatsApp verdict feed
// ─────────────────────────────────────────────────────────────────────────────
function ext(p: Partial<DocExtraction>): DocExtraction {
  return {
    bill_index: 0,
    status: "done",
    document_type: "tax_invoice",
    direction: "purchase",
    vendor_name: null, vendor_gstin: null, buyer_name: null, buyer_gstin: null,
    invoice_number: null, invoice_date: null, place_of_supply: null,
    line_items: [],
    taxable_amount: null, cgst_amount: null, sgst_amount: null, igst_amount: null, cess_amount: null,
    total_amount: null, confidence: 0.97, needs_review: false,
    itc_scenario: null, itc_blocked: false, itc_amount: null, blocked_category: null, flagged_for_review: false,
    ...p,
  }
}
function doc(
  id: string, mime: string, size: number, created: string, e: DocExtraction,
): DocRow {
  return { id, original_filename: `${id}.${mime === "application/pdf" ? "pdf" : "jpg"}`, mime_type: mime, size_bytes: size, source: "whatsapp", created_at: created, extraction: e, bills: [e] }
}

export const demoDocs: DocRow[] = [
  doc("d01", "image/jpeg", 284000, "2026-05-19T10:21:00Z", ext({
    document_type: "tax_invoice", vendor_name: "Tata Steel Ltd", vendor_gstin: "27AAACT2727Q1ZW",
    invoice_number: "TS/2026/8583", invoice_date: "2026-05-19", place_of_supply: "27-Maharashtra",
    taxable_amount: 100000, cgst_amount: 9000, sgst_amount: 9000, igst_amount: 0, total_amount: 118000,
    itc_scenario: "claimable_pending_connector", itc_amount: 18000,
    line_items: [{ description: "TMT Steel Bars Fe-500D", hsn_sac: "7214", taxable_value: 100000, gst_rate: 18 }],
  })),
  doc("d02", "application/pdf", 96000, "2026-05-18T08:02:00Z", ext({
    vendor_name: "Reliance Digital Retail", vendor_gstin: "27AABCR1234K1Z9",
    invoice_number: "RD/26/44120", invoice_date: "2026-05-17", place_of_supply: "27-Maharashtra",
    taxable_amount: 60000, cgst_amount: 5400, sgst_amount: 5400, total_amount: 70800,
    itc_scenario: "claimable_pending_connector", itc_amount: 10800,
  })),
  doc("d03", "image/jpeg", 198000, "2026-05-16T13:40:00Z", ext({
    document_type: "receipt", vendor_name: "Suvai Restaurant", vendor_gstin: "27AAHFS6622L1ZP",
    invoice_number: "8583", invoice_date: "2026-05-16", place_of_supply: "27-Maharashtra",
    taxable_amount: 1700, cgst_amount: 102.5, sgst_amount: 102.5, total_amount: 1905,
    itc_scenario: "blocked", itc_blocked: true, itc_amount: 0, blocked_category: "food_beverage",
    line_items: [{ description: "Team lunch — 6 thali", hsn_sac: "9963", taxable_value: 1700, gst_rate: 5 }],
  })),
  doc("d04", "image/jpeg", 412000, "2026-05-14T09:15:00Z", ext({
    vendor_name: "Honda Cars India", vendor_gstin: "06AAACH1100D1Z4",
    invoice_number: "HCI/2026/2231", invoice_date: "2026-05-13", place_of_supply: "27-Maharashtra",
    taxable_amount: 716101, igst_amount: 128898, total_amount: 845000,
    itc_scenario: "blocked", itc_blocked: true, itc_amount: 0, blocked_category: "motor_vehicles",
    line_items: [{ description: "Honda City ZX CVT", hsn_sac: "8703", taxable_value: 716101, gst_rate: 18 }],
  })),
  doc("d05", "application/pdf", 74000, "2026-05-12T16:30:00Z", ext({
    vendor_name: "Mehta & Associates (Legal)", vendor_gstin: "27AALFM7788K1ZR",
    invoice_number: "MA/26-27/014", invoice_date: "2026-05-11", place_of_supply: "27-Maharashtra",
    taxable_amount: 50000, cgst_amount: 4500, sgst_amount: 4500, total_amount: 59000,
    itc_scenario: "reverse_charge", itc_amount: 9000,
    line_items: [{ description: "Legal advisory — contract review", hsn_sac: "9982", taxable_value: 50000, gst_rate: 18 }],
  })),
  doc("d06", "image/jpeg", 233000, "2026-05-10T11:05:00Z", ext({
    vendor_name: "QuickShip Logistics", vendor_gstin: "27QUICK1234Z9ZZ",
    invoice_number: "QS/5521", invoice_date: "2026-05-09", place_of_supply: "27-Maharashtra",
    taxable_amount: 20000, cgst_amount: 1800, sgst_amount: 1800, total_amount: 23600,
    itc_scenario: "invalid_gstin", itc_amount: 3600, confidence: 0.58, needs_review: true, flagged_for_review: true,
  })),
  doc("d07", "application/pdf", 91000, "2026-05-09T10:00:00Z", ext({
    vendor_name: "Reliance Digital Retail", vendor_gstin: "27AABCR1234K1Z9",
    invoice_number: "RD/26/44120", invoice_date: "2026-05-17", place_of_supply: "27-Maharashtra",
    taxable_amount: 60000, cgst_amount: 5400, sgst_amount: 5400, total_amount: 70800,
    itc_scenario: "duplicate", itc_amount: 0,
  })),
  doc("d08", "image/jpeg", 176000, "2026-05-08T14:22:00Z", ext({
    vendor_name: "BVM Infotech", vendor_gstin: "27AAFCB2299M1Z0",
    invoice_number: "BVM/2026/771", invoice_date: "2026-05-07", place_of_supply: "27-Maharashtra",
    taxable_amount: 15000, cgst_amount: 1350, sgst_amount: 1350, total_amount: 17700,
    itc_scenario: "claimable_pending_connector", itc_amount: 2700,
    line_items: [{ description: "Annual software licence — 5 seats", hsn_sac: "9983", taxable_value: 15000, gst_rate: 18 }],
  })),
  doc("d09", "application/pdf", 102000, "2026-05-06T09:48:00Z", ext({
    vendor_name: "Amazon Web Services India", vendor_gstin: "27AABCA9911P1Z5",
    invoice_number: "AWS/IN/2026/0593", invoice_date: "2026-05-05", place_of_supply: "27-Maharashtra",
    taxable_amount: 90000, cgst_amount: 8100, sgst_amount: 8100, total_amount: 106200,
    itc_scenario: "claimable_pending_connector", itc_amount: 16200,
  })),
  doc("d10", "image/jpeg", 209000, "2026-05-05T18:11:00Z", ext({
    document_type: "receipt", vendor_name: "Lakmé Salon", vendor_gstin: "27AAACL5566N1ZT",
    invoice_number: "LK/2231", invoice_date: "2026-05-04", place_of_supply: "27-Maharashtra",
    taxable_amount: 4000, cgst_amount: 360, sgst_amount: 360, total_amount: 4720,
    itc_scenario: "blocked", itc_blocked: true, itc_amount: 0, blocked_category: "beauty_wellness",
  })),
  doc("d11", "image/jpeg", 158000, "2026-05-03T12:33:00Z", ext({
    vendor_name: "Staples India", vendor_gstin: "27AAACS2244R1Z8",
    invoice_number: "STP/26/1180", invoice_date: "2026-05-02", place_of_supply: "27-Maharashtra",
    taxable_amount: 30000, cgst_amount: 2700, sgst_amount: 2700, total_amount: 35400,
    itc_scenario: "claimable_pending_connector", itc_amount: 5400,
  })),
  doc("d12", "application/pdf", 88000, "2026-05-02T08:20:00Z", ext({
    vendor_name: "Croma Infiniti Retail", vendor_gstin: "29AABCI9012C1Z8",
    invoice_number: "CR/BLR/9921", invoice_date: "2026-05-01", place_of_supply: "27-Maharashtra",
    taxable_amount: 42000, igst_amount: 7560, total_amount: 49560,
    itc_scenario: null, // pending
  })),
  doc("d13", "image/jpeg", 191000, "2026-04-28T15:10:00Z", ext({
    vendor_name: "GoFreight Carriers", vendor_gstin: "24AAGCG3311L1Z9",
    invoice_number: "GF/26/4412", invoice_date: "2026-04-27", place_of_supply: "27-Maharashtra",
    taxable_amount: 18000, igst_amount: 900, total_amount: 18900,
    itc_scenario: "reverse_charge", itc_amount: 900,
  })),
  doc("d14", "application/pdf", 79000, "2026-04-25T10:42:00Z", ext({
    vendor_name: "Office Mart Supplies", vendor_gstin: "27AAACO7788Q1Z1",
    invoice_number: "OM/26/3390", invoice_date: "2026-04-24", place_of_supply: "27-Maharashtra",
    taxable_amount: 12000, cgst_amount: 1080, sgst_amount: 1080, total_amount: 14160,
    itc_scenario: null, confidence: 0.61, needs_review: true, flagged_for_review: true,
  })),
]

// uploads for the month drill-down come from demoDocs dated to that period
function uploadsForPeriod(period: string): UploadInvoice[] {
  const mm = period.slice(0, 2), yyyy = period.slice(2)
  return demoDocs
    .filter((d) => {
      const dt = d.extraction?.invoice_date
      return dt && dt.slice(0, 4) === yyyy && dt.slice(5, 7) === mm
    })
    .map((d) => ({
      id: d.id,
      vendorName: d.extraction?.vendor_name ?? null,
      invoiceNo: d.extraction?.invoice_number ?? null,
      invoiceDate: d.extraction?.invoice_date ?? null,
      docType: d.extraction?.document_type ?? null,
      total: d.extraction?.total_amount ?? null,
      itcScenario: d.extraction?.itc_scenario ?? null,
    }))
}

for (const m of RAW) {
  const sales = SALES_BY_PERIOD[m.period]
  const purchases = PURCHASES_BY_PERIOD[m.period]
  const uploads = uploadsForPeriod(m.period)
  demoMonthInvoices[m.period] = {
    period: m.period,
    label: m.label,
    sales,
    purchases,
    uploads,
    counts: { sales: sales.length, purchases: purchases.length, uploads: uploads.length },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ITC TRACKING — CreditData + CreditHistory
// ─────────────────────────────────────────────────────────────────────────────
const allInvoices: CreditInvoice[] = RAW.flatMap((m) => PURCHASES_BY_PERIOD[m.period])

const trend: TrendPoint[] = [...RAW].reverse().map((m) => ({
  period: m.period,
  label: m.short,
  fullLabel: m.label,
  itcAvailable: m.itcAvail,
  itcUnavailable: m.itcUnavail,
  invoices: m.docs,
}))

const supplierMap = new Map<string, SupplierRollup>()
const supplierPeriods = new Map<string, Set<string>>()
for (const inv of allInvoices) {
  const cur = supplierMap.get(inv.supplierGstin) ?? {
    gstin: inv.supplierGstin, name: inv.supplierName, invoiceCount: 0, totalTax: 0, itcAvailable: 0, periods: 0,
  }
  cur.invoiceCount += 1
  cur.totalTax = r2(cur.totalTax + inv.totalTax)
  if (inv.itcAvailable) cur.itcAvailable = r2(cur.itcAvailable + inv.totalTax)
  supplierMap.set(inv.supplierGstin, cur)
  if (!supplierPeriods.has(inv.supplierGstin)) supplierPeriods.set(inv.supplierGstin, new Set())
  supplierPeriods.get(inv.supplierGstin)!.add(inv.period)
}
const suppliers: SupplierRollup[] = [...supplierMap.values()]
  .map((s) => ({ ...s, periods: supplierPeriods.get(s.gstin)?.size ?? 1 }))
  .sort((a, b) => b.totalTax - a.totalTax)

const imsAgg = { accepted: 0, rejected: 0, pending: 0, noAction: 0 }
for (const inv of allInvoices) {
  if (inv.imsStatus === "accepted") imsAgg.accepted++
  else if (inv.imsStatus === "rejected") imsAgg.rejected++
  else if (inv.imsStatus === "pending") imsAgg.pending++
  else imsAgg.noAction++
}

const kpis: CreditKpis = {
  totalItc: RAW.reduce((s, m) => s + m.itcAvail, 0),
  itcUnavailable: RAW.reduce((s, m) => s + m.itcUnavail, 0),
  taxable: RAW.reduce((s, m) => s + m.pur, 0),
  invoiceCount: allInvoices.length,
  supplierCount: suppliers.length,
  months: RAW.length,
  ims: imsAgg,
}

export const demoCreditData: CreditData = {
  invoices: allInvoices,
  trend,
  suppliers,
  periods: RAW.map((m) => ({ value: m.period, label: m.label })),
  kpis,
  lastSynced: DEMO_SYNCED,
}

// CreditHistory — Section 16(4) deadline per FY; underclaimed gap = At Risk
function deadlineISO(fy: string): string {
  // 30 Nov of the year the FY ends in. "2025-26" → ends 2026 → 2026-11-30
  const endYear = 2000 + Number(fy.slice(5))
  return `${endYear}-11-30`
}
const REF = Date.UTC(2026, 5, 22) // 22 Jun 2026
function daysBetween(iso: string): number {
  const [y, mo, d] = iso.split("-").map(Number)
  return Math.round((Date.UTC(y, mo - 1, d) - REF) / 86400000)
}

const creditMonths: CreditMonth[] = RAW.map((m) => {
  const variance = r2(m.itcAvail - m.claimed)
  const dl = deadlineISO(m.fy)
  const passed = daysBetween(dl) < 0
  const unclaimed = Math.max(0, variance)
  return {
    period: m.period,
    label: m.label,
    fy: m.fy,
    claimable: m.itcAvail,
    claimed: m.claimed,
    variance,
    atRisk: passed ? 0 : unclaimed,
    lost: passed ? unclaimed : 0,
    deadline: dl,
    deadlinePassed: passed,
    status: m.b3Filed ? "filed" : "pending",
    notSynced: false,
    invoiceCount: m.docs,
  }
})

const fySet = new Map<string, FyDeadline>()
for (const cm of creditMonths) {
  const dl = cm.deadline
  const cur = fySet.get(cm.fy) ?? { fy: cm.fy, date: dl, daysLeft: daysBetween(dl), unclaimed: 0, passed: cm.deadlinePassed }
  cur.unclaimed = r2(cur.unclaimed + cm.atRisk)
  fySet.set(cm.fy, cur)
}
const deadlines: FyDeadline[] = [...fySet.values()].sort((a, b) => a.daysLeft - b.daysLeft)

export const demoCreditHistory: CreditHistory = {
  months: creditMonths,
  currentClaimed: r2(creditMonths.reduce((s, m) => s + (m.claimed ?? 0), 0)),
  totals: {
    claimable: r2(creditMonths.reduce((s, m) => s + m.claimable, 0)),
    claimed: r2(creditMonths.reduce((s, m) => s + (m.claimed ?? 0), 0)),
    atRisk: r2(creditMonths.reduce((s, m) => s + m.atRisk, 0)),
    lost: r2(creditMonths.reduce((s, m) => s + m.lost, 0)),
  },
  deadlines,
  lastSynced: DEMO_SYNCED,
  approx: false,
}

// ── IMS inbox (Invoice Management System) ───────────────────────────────────────
// A realistic inbox for Veridian: mostly awaiting action so the deemed-acceptance
// risk banner has a meaningful figure, plus a few already-actioned docs.
function imsDoc(
  id: string, section: string, name: string, gstin: string,
  docNumber: string, docDate: string, sourceRtnprd: string,
  taxable: number, taxes: { igst?: number; cgst?: number; sgst?: number; cess?: number },
  portalStatus: ImsPortalStatus,
  queued?: "A" | "R" | "P",
): ImsInboxItem {
  const igst = taxes.igst ?? 0, cgst = taxes.cgst ?? 0, sgst = taxes.sgst ?? 0, cess = taxes.cess ?? 0
  const tax = r2(igst + cgst + sgst + cess)
  return {
    id,
    section: section as ImsInboxItem["section"],
    supplierGstin: gstin,
    supplierName: name,
    docNumber,
    docDate,
    docType: section.includes("cn") ? "C" : section.includes("dn") ? "D" : "R",
    sourceForm: section === "b2ba" ? "R1A" : "R1",
    sourceRtnprd,
    pos: gstin.slice(0, 2),
    invValue: r2(taxable + tax),
    taxable,
    igst, cgst, sgst, cess,
    tax,
    portalStatus,
    desiredAction: queued ?? null,
    pushState: queued ? "pending" : "none",
    pushError: null,
    fetchedAt: DEMO_SYNCED,
  }
}

const demoImsItems: ImsInboxItem[] = [
  imsDoc("a1b2c3d4-0001-4a1b-8c1d-000000000001", "b2b",   "Tata Steel Ltd",          "27AAACT2727Q1ZW", "INV/TS/2026/4471", "02-06-2026", "062026", 248000, { cgst: 22320, sgst: 22320 }, "no_action"),
  imsDoc("a1b2c3d4-0002-4a1b-8c1d-000000000002", "b2b",   "Reliance Digital Retail", "27AABCR1234K1Z9", "RDR-99214",        "28-05-2026", "052026", 86500,  { cgst: 7785,  sgst: 7785  }, "accepted"),
  imsDoc("a1b2c3d4-0003-4a1b-8c1d-000000000003", "b2b",   "Asian Paints Ltd",        "27AAACA1234N1Z2", "AP/MH/55120",      "31-05-2026", "052026", 134200, { cgst: 12078, sgst: 12078 }, "no_action"),
  imsDoc("a1b2c3d4-0004-4a1b-8c1d-000000000004", "b2b",   "Crompton Greaves",        "27AAFCC8765P1Z4", "CG-2026-8841",     "05-06-2026", "062026", 67400,  { cgst: 6066,  sgst: 6066  }, "pending"),
  imsDoc("a1b2c3d4-0005-4a1b-8c1d-000000000005", "b2b",   "Berger Logistics",        "24AAECB4567L1Z8", "BL/24/3390",       "30-05-2026", "052026", 41200,  { igst: 7416 },              "no_action"),
  imsDoc("a1b2c3d4-0006-4a1b-8c1d-000000000006", "b2b",   "Mahindra Steel Traders",  "27AAGCM3344H1Z1", "MST-7765",         "03-06-2026", "062026", 192500, { cgst: 17325, sgst: 17325 }, "no_action"),
  imsDoc("a1b2c3d4-0007-4a1b-8c1d-000000000007", "b2bcn", "Godrej Interio",          "27AAACG5678J1Z6", "CN/GI/214",        "04-06-2026", "062026", 28600,  { cgst: 2574,  sgst: 2574  }, "no_action"),
  imsDoc("a1b2c3d4-0008-4a1b-8c1d-000000000008", "b2b",   "Havells India",           "06AAACH1122F1Z3", "HAV-061188",       "29-05-2026", "052026", 73900,  { igst: 13302 },             "rejected"),
  imsDoc("a1b2c3d4-0009-4a1b-8c1d-000000000009", "b2b",   "Pidilite Industries",     "27AAACP9090R1Z7", "PID/2026/662",     "27-05-2026", "052026", 53100,  { cgst: 4779,  sgst: 4779  }, "accepted"),
  imsDoc("a1b2c3d4-0010-4a1b-8c1d-000000000010", "b2b",   "Finolex Cables",          "27AAACF3210B1Z5", "FC-55410",         "06-06-2026", "062026", 118700, { cgst: 10683, sgst: 10683 }, "no_action", "A"),
  imsDoc("a1b2c3d4-0011-4a1b-8c1d-000000000011", "b2ba",  "Supreme Industries",      "27AAACS4488C1Z2", "SI/AM/1120",       "01-06-2026", "062026", 64500,  { cgst: 5805,  sgst: 5805  }, "no_action"),
]

// ── GSTR-2A live view (during-the-month inward) ─────────────────────────────────
export const demo2a: Live2a = {
  gstin: demoGstin,
  period: "052026",
  label: "May 2026",
  lastRefreshed: DEMO_SYNCED,
  totals: { suppliers: 8, docs: 14, taxable: 1106000, tax: 199080 },
  suppliers: [
    { gstin: "27AAACT2727Q1ZW", name: "Tata Steel Ltd",         invoiceCount: 3, taxable: 412000, tax: 74160, lastFiled: "03-06-2026" },
    { gstin: "27AAACA1234N1Z2", name: "Asian Paints Ltd",        invoiceCount: 2, taxable: 168000, tax: 30240, lastFiled: "05-06-2026" },
    { gstin: "27AAACP9090R1Z7", name: "Pidilite Industries",     invoiceCount: 2, taxable: 132000, tax: 23760, lastFiled: "02-06-2026" },
    { gstin: "27AAACG5678J1Z6", name: "Godrej Interio",          invoiceCount: 2, taxable: 119000, tax: 21420, lastFiled: "05-06-2026" },
    { gstin: "27AAFCC8765P1Z4", name: "Crompton Greaves",        invoiceCount: 1, taxable: 94000,  tax: 16920, lastFiled: "06-06-2026" },
    { gstin: "24AAECB4567L1Z8", name: "Berger Logistics",        invoiceCount: 2, taxable: 78000,  tax: 14040, lastFiled: "04-06-2026" },
    { gstin: "06AAACH1122F1Z3", name: "Havells India",           invoiceCount: 1, taxable: 56000,  tax: 10080, lastFiled: "07-06-2026" },
    { gstin: "27AAACF3210B1Z5", name: "Finolex Cables",          invoiceCount: 1, taxable: 47000,  tax: 8460,  lastFiled: "08-06-2026" },
  ],
  available: [
    { period: "052026", label: "May 2026", docs: 14 },
    { period: "062026", label: "Jun 2026", docs: 0 },
  ],
  eligible: [
    { period: "052026", label: "May 2026", docs: 14 },
    { period: "062026", label: "Jun 2026", docs: 0 },
  ],
  empty: false,
}

export const demoImsInbox: ImsInbox = {
  gstin: demoGstin,
  items: demoImsItems,
  counts: (() => {
    let accepted = 0, rejected = 0, pending = 0, noAction = 0, queued = 0, taxAtRisk = 0
    for (const it of demoImsItems) {
      if (it.pushState === "pending" || it.pushState === "pushing") queued++
      if (it.portalStatus === "accepted") accepted++
      else if (it.portalStatus === "rejected") rejected++
      else if (it.portalStatus === "pending") pending++
      else if (it.desiredAction === null) { noAction++; taxAtRisk += it.tax }
    }
    return { total: demoImsItems.length, accepted, rejected, pending, noAction, queued, taxAtRisk: r2(taxAtRisk) }
  })(),
  syncedAt: DEMO_SYNCED,
}

// ── Filing status (Veridian is fully filed — no backlog, nothing incomplete) ────
export const demoFilingStatus: FilingStatus = {
  periods: [],
  incomplete: [],
  backlog: null,
  hasGaps: false,
}

// ── Consolidated unclaimed ITC — derived from the demo sources so it stays consistent ──
export const demoUnclaimed: UnclaimedItc = (() => {
  const a = demoCreditHistory.totals.atRisk
  const twobPeriods = new Set(RAW.map((m) => m.period))
  let b = 0, bCount = 0
  for (const it of demoImsItems) {
    const actionable = it.portalStatus === "no_action" || it.portalStatus === "pending"
    if (actionable && !twobPeriods.has(it.sourceRtnprd ?? "")) { b += it.tax; bCount++ }
  }
  b = r2(b)
  return {
    totalClaimable: r2(a + b),
    buckets: [
      {
        key: "pending_3b",
        label: "In your 2B — not yet claimed",
        amount: a,
        count: demoCreditHistory.months.filter((m) => m.atRisk > 0).length,
        detail: "Available in your GSTR-2B but not yet taken in GSTR-3B. Claim it before the Section 16(4) deadline.",
        cta: "Claim in your 3B",
        tone: "amber",
      },
      {
        key: "awaiting_ims",
        label: "Supplier-filed — not yet in your 2B",
        amount: b,
        count: bCount,
        detail: "Your vendors filed these, but they haven't entered your 2B yet. Act in IMS and file 3B to pull them in.",
        cta: "Review in IMS",
        tone: "blue",
      },
    ],
    atRisk: {
      key: "vendor_unfiled",
      label: "At risk — vendor hasn't filed (not in recoverable total)",
      amount: 14400,
      count: 1,
      detail: "Bills you forwarded with no matching invoice in your 2B/2A — the vendor hasn't filed. Chase them before the deadline or this credit won't reach you.",
      cta: "See Reconciliation",
      tone: "gray",
    },
    lost: demoCreditHistory.totals.lost,
    asOf: DEMO_SYNCED,
    // Demo months include filed 3Bs, so mirror the real read's estimate flag.
    approx: true,
  }
})()

// ── Reconciliation (bill ↔ 2B/2A) — showcase: mostly matched + a couple exceptions ──
export const demoReconcile: ReconView = {
  gstin: demoGstin,
  summary: { totalBills: 14, matched: 12, needsAttention: 0, notClaimable: 0, atRisk: 1, atRiskTax: 14400, review: 1, unbooked: 2, duplicates: 1, reconciledPct: 86 },
  atRisk: [
    {
      id: "rec-atrisk-1", billId: "demo-bill-atrisk-1", state: "missing_in_2b", tier: "none", matchSource: null,
      taxAmount: 14400,
      reasoning: "Not in your 2B/2A yet — the vendor likely hasn't filed it.",
      aiReasoning: "Not in your 2B/2A yet — the vendor likely hasn't filed it.",
      signals: { invoice: null, dateDeltaDays: null, valueMatch: null, source: null },
      bill: { name: "Skyline Hardware Pvt Ltd", gstin: "27AAFCS4521P1Z9", invoiceNo: "SKY/26-27/0442", date: "2026-05-22", taxable: 80000, tax: 14400 },
      matched: null,
    },
  ],
  review: [
    {
      id: "rec-review-1", billId: "demo-bill-review-1", state: "needs_review", tier: "ai", matchSource: null, taxAmount: 9180,
      reasoning: "Close to a Tata Steel 2B invoice, but 9 days apart — likely different.",
      aiReasoning: "Close to a Tata Steel 2B invoice, but 9 days apart — likely different.",
      signals: { invoice: "partial", dateDeltaDays: 9, valueMatch: false, source: "2b" },
      bill: { name: "Tata Steel Ltd", gstin: "27AAACT2727Q1ZW", invoiceNo: "TS-2026-5510", date: "2026-05-28", taxable: 51000, tax: 9180 },
      matched: null,
    },
  ],
  attention: [],
  notClaimable: [],
  matched: [
    { id: "rec-matched-1", billId: "demo-bill-matched-1", state: "matched_exact", tier: "exact", matchSource: "2b", taxAmount: 30240,
      reasoning: "Invoice number, date and value all line up with your GSTR-2B.",
      aiReasoning: null, signals: { invoice: "exact", dateDeltaDays: 0, valueMatch: true, source: "2b" },
      bill: { name: "Asian Paints Ltd", gstin: "27AAACA1234N1Z2", invoiceNo: "AP/MH/55120", date: "2026-05-31", taxable: 168000, tax: 30240 },
      matched: { name: "Asian Paints Ltd", gstin: "27AAACA1234N1Z2", invoiceNo: "AP/MH/55120", date: "31-05-2026", taxable: 168000, tax: 30240 } },
  ],
  duplicates: [
    { id: "rec-dup-1", billId: "demo-bill-dup-1", state: "duplicate", tier: "none", matchSource: null, taxAmount: 540,
      reasoning: "Already on file — not double-counted.",
      aiReasoning: null, signals: { invoice: null, dateDeltaDays: null, valueMatch: null, source: null },
      bill: { name: "Hotel Sunshine Residency", gstin: "27AAFCH8821R1Z4", invoiceNo: "HSR/2026/8810", date: "2026-05-19", taxable: 3000, tax: 540 },
      matched: null },
  ],
  unbooked: [
    { id: "rec-unb-1", billId: null, state: "unbooked", tier: "none", matchSource: "2b", taxAmount: 7785, bill: null,
      reasoning: "In your GSTR-2B — forward the bill to confirm it's yours.",
      aiReasoning: null, signals: { invoice: null, dateDeltaDays: null, valueMatch: null, source: "2b" },
      matched: { name: "Reliance Digital Retail", gstin: "27AABCR1234K1Z9", invoiceNo: "RDR-99214", date: "28-05-2026", taxable: 43250, tax: 7785 } },
    { id: "rec-unb-2", billId: null, state: "unbooked", tier: "none", matchSource: "2b", taxAmount: 4779, bill: null,
      reasoning: "In your GSTR-2B — forward the bill to confirm it's yours.",
      aiReasoning: null, signals: { invoice: null, dateDeltaDays: null, valueMatch: null, source: "2b" },
      matched: { name: "Pidilite Industries", gstin: "27AAACP9090R1Z7", invoiceNo: "PID/2026/662", date: "27-05-2026", taxable: 26550, tax: 4779 } },
  ],
  lastRun: DEMO_SYNCED,
  runId: "demo-run-1",
  runTrigger: "2B update",
}

// ── Overview Verdict — powers the new Covered Verdict overview page ───────────
import type { OverviewVerdict } from "@/lib/gst/overview-verdict"

const DEMO_ELIGIBLE = r2(RAW.reduce((s, m) => s + m.itcAvail, 0) - RAW.reduce((s, m) => s + m.itcUnavail, 0))
const DEMO_CLAIMED  = r2(RAW.reduce((s, m) => s + m.claimed, 0))
const DEMO_AT_RISK  = 14400  // unclaimed vendor-unfiled (from demoUnclaimed.atRisk.amount)
const DEMO_RECOVERABLE = r2(RAW.reduce((s, m) => s + m.itcAvail - m.claimed, 0) - RAW.reduce((s, m) => s + m.itcUnavail, 0))

export const demoOverviewVerdict: OverviewVerdict = {
  eligible: DEMO_ELIGIBLE,
  confirmedSlice: r2(DEMO_ELIGIBLE - 7785 - 4779),  // minus unbooked
  unbookedInWindow: r2(7785 + 4779),
  watching: {
    suppliers: RAW[0].suppliers,
    latestPeriodLabel: RAW[0].label,
    updatedAt: DEMO_SYNCED,
  },
  backlog: null,
  pastCutoffTax: 0,
  connection: { status: "active", gstin: demoGstin, legalName: demoLegalName, live: true, tokenExpiresAt: null, sessionStartedAt: DEMO_SYNCED },
  needsYou: [
    {
      id: "vendor_unfiled",
      tone: "warning",
      icon: "AlertTriangle",
      title: "1 vendor hasn't filed",
      body: "Berger Logistics has ₹14,400 of your credit held up. Nudge them to file.",
      ctaLabel: "See vendors",
      ctaHref: "/demo/reconcile",
      amount: DEMO_AT_RISK,
    },
    {
      id: "pending_3b",
      tone: "warning",
      icon: "Clock",
      title: "₹55,400 in 2B — not yet claimed",
      body: "Mar and Feb 2026 are underclaimed. Claim before the Nov 2026 Section 16(4) deadline.",
      ctaLabel: "View ITC tracking",
      ctaHref: "/demo/credit",
      amount: 55400,
    },
  ],
  needsYouCount: 2,
  recoverableNow: DEMO_RECOVERABLE,
  recoverableIsEstimate: true,
  atRiskOutside: DEMO_AT_RISK,
  topVendorName: "Berger Logistics",
  nearestDeadline: { label: "30 Nov 2026", daysLeft: 153 },
  breakdown: {
    // grossAvailable is the AVAILABLE figure (already net of GSTN-ineligible), so
    // grossAvailable − blockedInPortal === eligible (the panel reconciles). Matches
    // real semantics where 2B itc_available already excludes itc_unavailable.
    grossAvailable: DEMO_ELIGIBLE,
    itcUnavailable: r2(RAW.reduce((s, m) => s + m.itcUnavail, 0)),
    blockedInPortal: 0,
  },
  periods: RAW.slice(0, 6).map((m) => ({ label: m.label, docs: m.docs, itcAvailable: m.itcAvail })),
  pausedPeriods: [],
  billsCaptured: demoDocs.length,
  latestPeriodLabel: RAW[0].label,
  fy: "2025-26",
  allClear: false,
}

// ── Deadlines (demo) ─────────────────────────────────────────────────────────
import type { DeadlineItem, DeadlinesView } from "@/lib/gst/deadlines"

// Static, illustrative dates — demo-world "now" is early July 2026, so June is the
// live filing cycle (a good filer hasn't hit its Jul 11 / Jul 20 deadlines yet).
const DEMO_DL_BASE = new Date("2026-07-08T18:29:59Z").getTime()
const demoDue = (days: number) => new Date(DEMO_DL_BASE + days * 86_400_000).toISOString()

const demoDeadlineItems: DeadlineItem[] = [
  { id: "rev180:overdue", kind: "reversal_180", period: null, title: "Pay Berger Logistics to keep ₹18,000 ITC",
    subtitle: "Invoice BL/2026/338 — unpaid past 180 days reverses this ITC.",
    dueDate: demoDue(-3), daysLeft: -3, urgency: "overdue", amount: 18000, ctaLabel: "Overview", ctaHref: "/demo" },
  { id: "gstr1:062026", kind: "gstr1", period: "062026", title: "File GSTR-1 for Jun 2026",
    subtitle: "Outward supplies — late filing hits your buyers' 2B + late fees.",
    dueDate: demoDue(3), daysLeft: 3, urgency: "due_soon", amount: null, ctaLabel: "My GST", ctaHref: "/demo/gst" },
  { id: "ims:next", kind: "ims", period: null, title: "Act on 6 IMS invoices before deemed acceptance",
    subtitle: "Accept / reject by the 14th, or they auto-enter your 2B.",
    dueDate: demoDue(6), daysLeft: 6, urgency: "due_soon", amount: 41200, ctaLabel: "Review in IMS", ctaHref: "/demo/ims" },
  { id: "gstr3b:062026", kind: "gstr3b", period: "062026", title: "File GSTR-3B for Jun 2026",
    subtitle: "Summary + tax payment. Pending 3B pauses your later 2B.",
    dueDate: demoDue(12), daysLeft: 12, urgency: "upcoming", amount: null, ctaLabel: "ITC Tracking", ctaHref: "/demo/credit" },
  { id: "rev180:soon", kind: "reversal_180", period: null, title: "Pay Havells India to keep ₹7,500 ITC",
    subtitle: "Invoice HAV/26/1180 — unpaid past 180 days reverses this ITC.",
    dueDate: demoDue(20), daysLeft: 20, urgency: "upcoming", amount: 7500, ctaLabel: "Overview", ctaHref: "/demo" },
  { id: "itc164:2025-26", kind: "itc_164", period: null, title: "Claim FY 2025-26 ITC before it's lost",
    subtitle: "Section 16(4) — unclaimed credit forfeits after this date.",
    dueDate: demoDue(145), daysLeft: 145, urgency: "later", amount: 55400, ctaLabel: "ITC Tracking", ctaHref: "/demo/credit" },
]

const demoBuckets = {
  overdue:  demoDeadlineItems.filter((i) => i.urgency === "overdue"),
  dueSoon:  demoDeadlineItems.filter((i) => i.urgency === "due_soon"),
  upcoming: demoDeadlineItems.filter((i) => i.urgency === "upcoming"),
  later:    demoDeadlineItems.filter((i) => i.urgency === "later"),
}

export const demoDeadlines: DeadlinesView = {
  items: demoDeadlineItems,
  buckets: demoBuckets,
  next: demoDeadlineItems.find((i) => i.urgency !== "overdue") ?? null,
  counts: { overdue: demoBuckets.overdue.length, dueSoon: demoBuckets.dueSoon.length, total: demoDeadlineItems.length },
  totalAtStake: [...demoBuckets.overdue, ...demoBuckets.dueSoon].reduce((s, i) => s + (i.amount ?? 0), 0),
  asOf: demoDue(0),
}

// ── Vendors (supplier tracking) ─────────────────────────────────────────────────
// Same supplier universe as demo2a / demoImsItems so the Vendors page reconciles with
// Overview ("watching 12 suppliers", "Berger Logistics has ₹14,400 held up") and 2A Live.
function demoVendor(
  gstin: string | null, name: string, invoiceCount: number, totalTax: number,
  status: VendorStatus, lastActivityKey: number, extra: Partial<VendorRow> = {},
): VendorRow {
  return {
    key: gstin ?? name.toUpperCase(),
    gstin, name, invoiceCount, totalTax,
    atRiskCount: 0, atRiskTax: 0, blockedTax: 0, blockedCount: 0, rcmTax: 0, rcmCount: 0,
    unbookedCount: 0, matchedCount: invoiceCount,
    lastActivity: "May 2026", lastActivityKey,
    reprInvoiceNo: null, reprInvoiceDate: null, contact: null, status,
    ...extra,
  }
}

export const demoVendors: VendorsView = {
  vendors: [
    // The one supplier holding up credit — hasn't filed, so it isn't in your 2B yet.
    demoVendor("24AAECB4567L1Z8", "Berger Logistics", 2, 14400, "at_risk", 20260530, {
      atRiskCount: 1, atRiskTax: 14400, matchedCount: 1,
      reprInvoiceNo: "BL/24/3390", reprInvoiceDate: "2026-05-30",
      contact: { phone: null, email: null, optedOut: false, lastNudgedAt: null, nudgeCount: 0, lastReply: null, lastReplyAt: null, replyIntent: null },
    }),
    // In your 2B but 17(5)-blocked — can't be claimed; shown so you don't chase it.
    demoVendor("06AAACH1122F1Z3", "Havells India", 1, 13300, "blocked", 20260529, {
      blockedTax: 13300, blockedCount: 1, matchedCount: 0,
      reprInvoiceNo: "HAV-061188", reprInvoiceDate: "2026-05-29",
    }),
    demoVendor("27AAACT2727Q1ZW", "Tata Steel Ltd", 3, 74160, "ok", 20260603),
    demoVendor("27AAACA1234N1Z2", "Asian Paints Ltd", 2, 30240, "ok", 20260605),
    demoVendor("27AAGCM3344H1Z1", "Mahindra Steel Traders", 2, 34650, "ok", 20260603),
    demoVendor("27AAACP9090R1Z7", "Pidilite Industries", 2, 23760, "ok", 20260602),
    demoVendor("27AAACG5678J1Z6", "Godrej Interio", 2, 21420, "ok", 20260605),
    demoVendor("27AAFCC8765P1Z4", "Crompton Greaves", 1, 16920, "ok", 20260606),
    demoVendor("27AABCR1234K1Z9", "Reliance Digital Retail", 1, 15570, "ok", 20260528),
    demoVendor("27AAACS4488C1Z2", "Supreme Industries", 1, 11610, "ok", 20260601),
    demoVendor("27AAACF3210B1Z5", "Finolex Cables", 1, 8460, "ok", 20260608),
    // In your 2B but no bill from you yet — book it to claim.
    demoVendor(null, "Skyline Hardware Pvt Ltd", 1, 6800, "unbooked_only", 20260520, {
      unbookedCount: 1, matchedCount: 0,
    }),
  ],
  totals: {
    vendors: 12,
    atRiskVendors: 1,
    atRiskTax: 14400,
    atRiskInvoices: 1,
    blockedTax: 13300,
    rcmTax: 0,
  },
}
