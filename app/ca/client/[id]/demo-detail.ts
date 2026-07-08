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
  lastRun: "2026-06-18T03:12:00Z",
}
