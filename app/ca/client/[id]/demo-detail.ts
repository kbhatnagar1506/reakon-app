import type { CaClientDetail } from "@/lib/ca/portal"

// Representative synthetic client detail shown when a non-CA (public demo) opens a
// client from the demo console. A real CA sees getCaClientDetail (live, auth-gated).
export const DEMO_CLIENT_DETAIL: CaClientDetail = {
  client: { id: "demo", name: "Veridian Supply Co.", gstin: "27AAGCV1234M1Z8", state: "Maharashtra" },
  summary: {
    claimable: 842000, atRisk: 318000, unclaimed: 126000,
    matched: 71, needsAttention: 4, review: 2, unbooked: 6, reconciledPct: 86,
    nextDeadline: "GSTR-3B · May", nextDeadlineDays: 2,
  },
  rows: [
    { id: "e1", bucket: "at_risk", statusLabel: "At risk", vendor: "Sunrise Metals Pvt Ltd", gstin: "27AAECS4471K1Z2", invoiceNo: "SM/26/1187", date: "2026-05-08", taxable: 420000, tax: 75600, source: "—", reasoning: "Not in 2B/2A yet — the vendor likely hasn't filed it." },
    { id: "e2", bucket: "at_risk", statusLabel: "At risk", vendor: "Deccan Packaging", gstin: "27AAFCD8890L1Z9", invoiceNo: "DP-4472", date: "2026-05-02", taxable: 512000, tax: 92160, source: "—", reasoning: "Not in 2B/2A yet — the vendor likely hasn't filed it." },
    { id: "e3", bucket: "at_risk", statusLabel: "At risk", vendor: "Konark Tools", gstin: "24AAKCK1123P1Z6", invoiceNo: "KT/887", date: "2026-04-27", taxable: 305000, tax: 54900, source: "—", reasoning: "Not in 2B/2A yet — the vendor likely hasn't filed it." },
    { id: "e4", bucket: "attention", statusLabel: "Value mismatch", vendor: "Everest Chemicals", gstin: "27AABCE7781M1Z0", invoiceNo: "EC-2231", date: "2026-05-11", taxable: 118000, tax: 21240, source: "2B", reasoning: "Same invoice in your 2B, value differs — worth a check." },
    { id: "e5", bucket: "attention", statusLabel: "IMS rejected", vendor: "Blue Ocean Traders", gstin: "29AAGCB5567R1Z3", invoiceNo: "BO/558", date: "2026-04-30", taxable: 96000, tax: 17280, source: "2B", reasoning: "In your 2B, but you rejected it in IMS — not claimable." },
    { id: "e6", bucket: "review", statusLabel: "Needs review", vendor: "Sahyadri Enterprises", gstin: "27AAJCS2098N1Z4", invoiceNo: "SE-1120", date: "2026-05-06", taxable: 64000, tax: 11520, source: "—", reasoning: "Possible match to a 2A invoice — worth a look." },
    { id: "e7", bucket: "unbooked", statusLabel: "Unbooked", vendor: "Pioneer Rubber", gstin: "27AADCP4456K1Z7", invoiceNo: "PR/2290", date: "2026-05-04", taxable: 88000, tax: 15840, source: "2B", reasoning: "In your GSTR-2B — forward the bill to confirm it's yours." },
    { id: "e8", bucket: "unbooked", statusLabel: "Unbooked", vendor: "Meghna Papers", gstin: "19AAECM3312F1ZD", invoiceNo: "MP-771", date: "2026-05-09", taxable: 54000, tax: 9720, source: "2B", reasoning: "In your GSTR-2B — forward the bill to confirm it's yours." },
  ],
  deadlines: [
    { kind: "gstr3b", title: "File GSTR-3B for May 2026", subtitle: "Summary + tax payment. Pending 3B pauses your later 2B.", due: "2026-06-20T18:29:59Z", daysLeft: 2, amount: null, urgency: "due_soon" },
    { kind: "ims", title: "Act on 7 IMS invoices before deemed acceptance", subtitle: "Accept / reject by the 14th, or they auto-enter your 2B.", due: "2026-06-14T18:29:59Z", daysLeft: 4, amount: 42000, urgency: "due_soon" },
    { kind: "itc_164", title: "Claim FY 2025-26 ITC before it's lost", subtitle: "Section 16(4) — unclaimed credit forfeits after this date.", due: "2026-11-30T18:29:59Z", daysLeft: 160, amount: 126000, urgency: "later" },
    { kind: "reversal_180", title: "Pay Konark Tools to keep ₹54,900 ITC", subtitle: "Invoice KT/887 — unpaid past 180 days reverses this ITC.", due: "2026-06-25T18:29:59Z", daysLeft: 7, amount: 54900, urgency: "due_soon" },
  ],
  ims: [
    { supplier: "Everest Chemicals", gstin: "27AABCE7781M1Z0", docNumber: "EC-2231", date: "2026-05-11", tax: 21240, section: "b2b", deadline: "2026-06-14T18:29:59Z", pastCutoff: false },
    { supplier: "Pioneer Rubber", gstin: "27AADCP4456K1Z7", docNumber: "PR/2290", date: "2026-05-04", tax: 15840, section: "b2b", deadline: "2026-06-14T18:29:59Z", pastCutoff: false },
    { supplier: "Blue Ocean Traders", gstin: "29AAGCB5567R1Z3", docNumber: "BO/558", date: "2026-04-30", tax: 17280, section: "b2b", deadline: "2026-05-14T18:29:59Z", pastCutoff: true },
  ],
  register: [
    { supplier: "Everest Chemicals", gstin: "27AABCE7781M1Z0", invoiceNo: "EC-2231", date: "11-05-2026", period: "May 2026", taxable: 118000, tax: 21240, itcAvailable: true },
    { supplier: "Pioneer Rubber", gstin: "27AADCP4456K1Z7", invoiceNo: "PR/2290", date: "04-05-2026", period: "May 2026", taxable: 88000, tax: 15840, itcAvailable: true },
    { supplier: "Meghna Papers", gstin: "19AAECM3312F1ZD", invoiceNo: "MP-771", date: "09-05-2026", period: "May 2026", taxable: 54000, tax: 9720, itcAvailable: true },
    { supplier: "Blue Ocean Traders", gstin: "29AAGCB5567R1Z3", invoiceNo: "BO/558", date: "30-04-2026", period: "Apr 2026", taxable: 96000, tax: 17280, itcAvailable: false },
    { supplier: "Ashok Industrials", gstin: "27AAACA9981J1Z1", invoiceNo: "AI/3345", date: "07-05-2026", period: "May 2026", taxable: 210000, tax: 37800, itcAvailable: true },
  ],
  vendors: [
    { name: "Deccan Packaging", gstin: "27AAFCD8890L1Z9", invoices: 2, totalTax: 92160, atRiskTax: 92160, blockedTax: 0, unbooked: 0, matched: 0, status: "at_risk", statusLabel: "At risk", lastActivity: "May 2026" },
    { name: "Sunrise Metals Pvt Ltd", gstin: "27AAECS4471K1Z2", invoices: 3, totalTax: 95400, atRiskTax: 75600, blockedTax: 0, unbooked: 0, matched: 2, status: "at_risk", statusLabel: "At risk", lastActivity: "May 2026" },
    { name: "Konark Tools", gstin: "24AAKCK1123P1Z6", invoices: 2, totalTax: 60300, atRiskTax: 54900, blockedTax: 0, unbooked: 0, matched: 1, status: "at_risk", statusLabel: "At risk", lastActivity: "Apr 2026" },
    { name: "Blue Ocean Traders", gstin: "29AAGCB5567R1Z3", invoices: 1, totalTax: 17280, atRiskTax: 0, blockedTax: 17280, unbooked: 0, matched: 0, status: "blocked", statusLabel: "Blocked 17(5)", lastActivity: "Apr 2026" },
    { name: "Pioneer Rubber", gstin: "27AADCP4456K1Z7", invoices: 1, totalTax: 15840, atRiskTax: 0, blockedTax: 0, unbooked: 1, matched: 0, status: "unbooked_only", statusLabel: "Unbooked only", lastActivity: "May 2026" },
    { name: "Meghna Papers", gstin: "19AAECM3312F1ZD", invoices: 1, totalTax: 9720, atRiskTax: 0, blockedTax: 0, unbooked: 1, matched: 0, status: "unbooked_only", statusLabel: "Unbooked only", lastActivity: "May 2026" },
    { name: "Everest Chemicals", gstin: "27AABCE7781M1Z0", invoices: 4, totalTax: 45200, atRiskTax: 0, blockedTax: 0, unbooked: 0, matched: 4, status: "ok", statusLabel: "Reconciled", lastActivity: "May 2026" },
    { name: "Ashok Industrials", gstin: "27AAACA9981J1Z1", invoices: 5, totalTax: 37800, atRiskTax: 0, blockedTax: 0, unbooked: 0, matched: 5, status: "ok", statusLabel: "Reconciled", lastActivity: "May 2026" },
  ],
  itcSummary: [
    { category: "Available in 2B / 2A", amount: 926000, count: null, note: "Gross input credit reflected on the portal.", tone: "neutral" },
    { category: "Less: Blocked — Section 17(5)", amount: -84000, count: null, note: "Ineligible by law (motor vehicles, personal use, etc.).", tone: "blocked" },
    { category: "Eligible to claim", amount: 842000, count: null, note: "Net of 17(5) and reversals — the honest claimable figure.", tone: "claimable" },
    { category: "Pending in GSTR-3B — claim now", amount: 84000, count: null, note: "In your 2B but not yet claimed in a filed 3B.", tone: "recoverable" },
    { category: "Awaiting IMS action", amount: 42000, count: 7, note: "Accept in IMS to lock this credit before the 14th.", tone: "recoverable" },
    { category: "At risk — vendor hasn't filed", amount: 318000, count: 3, note: "Not on the portal yet; chase the supplier to file.", tone: "at_risk" },
  ],
  purchaseRegister: [
    { vendor: "Deccan Packaging", gstin: "27AAFCD8890L1Z9", invoiceNo: "DP-4472", date: "02-05-2026", docType: "invoice", taxable: 512000, tax: 92160, itcScenario: "claimable_pending_connector", itcAmount: 92160 },
    { vendor: "Sunrise Metals Pvt Ltd", gstin: "27AAECS4471K1Z2", invoiceNo: "SM/26/1187", date: "08-05-2026", docType: "invoice", taxable: 420000, tax: 75600, itcScenario: "claimable_pending_connector", itcAmount: 75600 },
    { vendor: "Konark Tools", gstin: "24AAKCK1123P1Z6", invoiceNo: "KT/887", date: "27-04-2026", docType: "invoice", taxable: 305000, tax: 54900, itcScenario: "claimable_pending_connector", itcAmount: 54900 },
    { vendor: "Ashok Industrials", gstin: "27AAACA9981J1Z1", invoiceNo: "AI/3345", date: "07-05-2026", docType: "invoice", taxable: 210000, tax: 37800, itcScenario: "claimable", itcAmount: 37800 },
    { vendor: "Everest Chemicals", gstin: "27AABCE7781M1Z0", invoiceNo: "EC-2231", date: "11-05-2026", docType: "invoice", taxable: 118000, tax: 21240, itcScenario: "claimable", itcAmount: 21240 },
    { vendor: "Blue Ocean Traders", gstin: "29AAGCB5567R1Z3", invoiceNo: "BO/558", date: "30-04-2026", docType: "invoice", taxable: 96000, tax: 17280, itcScenario: "blocked", itcAmount: 0 },
  ],
  documents: [
    { fileName: "SM_1187.pdf", docType: "invoice", direction: "purchase", party: "Sunrise Metals Pvt Ltd", invoiceNo: "SM/26/1187", date: "08-05-2026", amount: 495600, source: "whatsapp", status: "done", uploaded: "2026-05-09" },
    { fileName: "DP-4472.jpg", docType: "invoice", direction: "purchase", party: "Deccan Packaging", invoiceNo: "DP-4472", date: "02-05-2026", amount: 604160, source: "whatsapp", status: "done", uploaded: "2026-05-03" },
    { fileName: "KT-887-scan.pdf", docType: "invoice", direction: "purchase", party: "Konark Tools", invoiceNo: "KT/887", date: "27-04-2026", amount: 359900, source: "email", status: "done", uploaded: "2026-04-28" },
    { fileName: "EC-2231.pdf", docType: "invoice", direction: "purchase", party: "Everest Chemicals", invoiceNo: "EC-2231", date: "11-05-2026", amount: 139240, source: "whatsapp", status: "done", uploaded: "2026-05-12" },
    { fileName: "BlueOcean_558.png", docType: "invoice", direction: "purchase", party: "Blue Ocean Traders", invoiceNo: "BO/558", date: "30-04-2026", amount: 113280, source: "whatsapp", status: "done", uploaded: "2026-05-01" },
    { fileName: "AshokInd_3345.pdf", docType: "invoice", direction: "purchase", party: "Ashok Industrials", invoiceNo: "AI/3345", date: "07-05-2026", amount: 247800, source: "whatsapp", status: "done", uploaded: "2026-05-08" },
    { fileName: "Veridian-OUT-9921.pdf", docType: "tax invoice", direction: "sales", party: "Nimbus Retail LLP", invoiceNo: "VS/9921", date: "05-05-2026", amount: 288000, source: "upload", status: "done", uploaded: "2026-05-06" },
  ],
  salesInvoices: [
    { buyerGstin: "27AABCN1234R1Z5", invoiceNo: "VS/9921", date: "05-05-2026", period: "May 2026", placeOfSupply: "Maharashtra", taxable: 244068, igst: 0, cgst: 21966, sgst: 21966, tax: 43932, invoiceValue: 288000 },
    { buyerGstin: "24AACCP7788Q1Z9", invoiceNo: "VS/9930", date: "07-05-2026", period: "May 2026", placeOfSupply: "Gujarat", taxable: 390000, igst: 70200, cgst: 0, sgst: 0, tax: 70200, invoiceValue: 460200 },
    { buyerGstin: "29AAFCT5566H1Z2", invoiceNo: "VS/9944", date: "12-05-2026", period: "May 2026", placeOfSupply: "Karnataka", taxable: 158000, igst: 28440, cgst: 0, sgst: 0, tax: 28440, invoiceValue: 186440 },
    { buyerGstin: "27AAGCV0099K1Z7", invoiceNo: "VS/9951", date: "18-05-2026", period: "May 2026", placeOfSupply: "Maharashtra", taxable: 92000, igst: 0, cgst: 8280, sgst: 8280, tax: 16560, invoiceValue: 108560 },
    { buyerGstin: "07AAECS3311M1Z4", invoiceNo: "VS/9820", date: "22-04-2026", period: "Apr 2026", placeOfSupply: "Delhi", taxable: 512000, igst: 92160, cgst: 0, sgst: 0, tax: 92160, invoiceValue: 604160 },
    { buyerGstin: "33AAKCR8899L1Z0", invoiceNo: "VS/9805", date: "16-04-2026", period: "Apr 2026", placeOfSupply: "Tamil Nadu", taxable: 205000, igst: 36900, cgst: 0, sgst: 0, tax: 36900, invoiceValue: 241900 },
  ],
  lastRun: "2026-06-18T03:12:00Z",
}
