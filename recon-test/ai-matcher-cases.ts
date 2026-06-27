// Focused test set for the AI matching tier (matchInvoiceAI). These hit the
// cases the AI tier EXISTS for — where exact + fuzzy matching give up: invoice
// number drift (separators / leading zeros / prefixes / case / OCR), amount
// rounding, near-value collisions, wrong-supplier, genuine no-match, and
// ambiguity. Feed each (bill, candidates) straight to matchInvoiceAI — no
// images / extraction needed — and check the verdict + chosen candidate.
import type { AiMatchBill, AiMatchCandidate, AiMatchVerdict } from "../lib/gemini"

export interface MatchCase {
  name: string
  why: string
  bill: AiMatchBill
  candidates: AiMatchCandidate[]
  expect: { verdict: AiMatchVerdict; matchedId?: string | null }
  /** Extra acceptable verdicts for genuinely borderline cases. */
  accept?: AiMatchVerdict[]
}

const A = "27AAACA1234A1Z5" // supplier A
const B = "29BBBCB5678B1Z2" // supplier B (different)
const C = "06CCCCC9999C1Z9" // supplier C

export const AI_MATCH_CASES: MatchCase[] = [
  {
    name: "separator + leading-zero drift",
    why: "INV/2024/0012 vs INV-2024-12 — same invoice, normalize separators + zeros",
    bill: { vendorGstin: A, vendorName: "Acme Traders", invoiceNumber: "INV/2024/0012", invoiceDate: "2024-05-10", taxable: 10000, tax: 1800, total: 11800 },
    candidates: [{ id: "c1", supplierGstin: A, supplierName: "Acme Traders", invoiceNumber: "INV-2024-12", invoiceDate: "10/05/2024", taxable: 10000, tax: 1800 }],
    expect: { verdict: "matched", matchedId: "c1" },
  },
  {
    name: "prefix difference",
    why: "PUNE/GST/77 vs bare 77 — strong GSTIN+date+amount, only a printed prefix differs",
    bill: { vendorGstin: A, invoiceNumber: "PUNE/GST/77", invoiceDate: "2024-06-01", taxable: 5000, tax: 900, total: 5900 },
    candidates: [{ id: "c1", supplierGstin: A, invoiceNumber: "77", invoiceDate: "2024-06-01", taxable: 5000, tax: 900 }],
    expect: { verdict: "matched", matchedId: "c1" },
    accept: ["unsure"],
  },
  {
    name: "OCR letter/digit confusion",
    why: "INV-O12 (letter O) vs INV-012 (zero) — classic OCR slip",
    bill: { vendorGstin: A, invoiceNumber: "INV-O12", invoiceDate: "2024-04-20", taxable: 2000, tax: 360, total: 2360 },
    candidates: [{ id: "c1", supplierGstin: A, invoiceNumber: "INV-012", invoiceDate: "2024-04-20", taxable: 2000, tax: 360 }],
    expect: { verdict: "matched", matchedId: "c1" },
  },
  {
    name: "minor rounding in amounts",
    why: "tax 1800.43 vs 1800, taxable 10002.40 vs 10000 — within rounding",
    bill: { vendorGstin: A, invoiceNumber: "BILL-9", invoiceDate: "2024-03-15", taxable: 10002.4, tax: 1800.43, total: 11802.83 },
    candidates: [{ id: "c1", supplierGstin: A, invoiceNumber: "BILL-9", invoiceDate: "15-03-2024", taxable: 10000, tax: 1800 }],
    expect: { verdict: "matched", matchedId: "c1" },
  },
  {
    name: "date format, same date",
    why: "2024-03-15 vs 15/03/2024",
    bill: { vendorGstin: A, invoiceNumber: "D-5", invoiceDate: "2024-03-15", taxable: 1000, tax: 180, total: 1180 },
    candidates: [{ id: "c1", supplierGstin: A, invoiceNumber: "D-5", invoiceDate: "15/03/2024", taxable: 1000, tax: 180 }],
    expect: { verdict: "matched", matchedId: "c1" },
  },
  {
    name: "case difference in number",
    why: "abc/12 vs ABC/12",
    bill: { vendorGstin: A, invoiceNumber: "abc/12", invoiceDate: "2024-05-10", taxable: 2500, tax: 450, total: 2950 },
    candidates: [{ id: "c1", supplierGstin: A, invoiceNumber: "ABC/12", invoiceDate: "2024-05-10", taxable: 2500, tax: 450 }],
    expect: { verdict: "matched", matchedId: "c1" },
  },
  {
    name: "wrong GSTIN — different supplier",
    why: "same number + amount but the supplier GSTIN differs → NOT the same invoice",
    bill: { vendorGstin: A, invoiceNumber: "X-1", invoiceDate: "2024-05-01", taxable: 4000, tax: 720, total: 4720 },
    candidates: [{ id: "c1", supplierGstin: B, invoiceNumber: "X-1", invoiceDate: "2024-05-01", taxable: 4000, tax: 720 }],
    expect: { verdict: "no_match", matchedId: null },
  },
  {
    name: "genuine no-match (supplier hasn't filed)",
    why: "none of the candidates is the bill's supplier/invoice",
    bill: { vendorGstin: A, invoiceNumber: "NEW-100", invoiceDate: "2024-07-01", taxable: 3000, tax: 540, total: 3540 },
    candidates: [
      { id: "c1", supplierGstin: B, invoiceNumber: "OTHER-5", invoiceDate: "2024-07-01", taxable: 3000, tax: 540 },
      { id: "c2", supplierGstin: C, invoiceNumber: "ZZ-9", invoiceDate: "2024-06-30", taxable: 9000, tax: 1620 },
    ],
    expect: { verdict: "no_match", matchedId: null },
  },
  {
    name: "empty candidate set",
    why: "no candidates at all → no_match",
    bill: { vendorGstin: A, invoiceNumber: "ANY-1", invoiceDate: "2024-05-01", taxable: 1000, tax: 180, total: 1180 },
    candidates: [],
    expect: { verdict: "no_match", matchedId: null },
  },
  {
    name: "near-value collision — pick the right one",
    why: "c2 has a near-identical amount but wrong GSTIN+number; must pick c1",
    bill: { vendorGstin: A, invoiceNumber: "A-100", invoiceDate: "2024-05-05", taxable: 5000, tax: 900, total: 5900 },
    candidates: [
      { id: "c1", supplierGstin: A, invoiceNumber: "A-100", invoiceDate: "2024-05-05", taxable: 5000, tax: 900 },
      { id: "c2", supplierGstin: B, invoiceNumber: "B-100", invoiceDate: "2024-05-05", taxable: 5001, tax: 900 },
    ],
    expect: { verdict: "matched", matchedId: "c1" },
  },
  {
    name: "one true match among same-vendor distractors",
    why: "same vendor has multiple invoices; only c2 is THIS bill",
    bill: { vendorGstin: A, vendorName: "Sharma & Co", invoiceNumber: "SHARMA/2024/045", invoiceDate: "2024-05-22", taxable: 15000, tax: 2700, total: 17700 },
    candidates: [
      { id: "c1", supplierGstin: B, invoiceNumber: "OTHER/1", invoiceDate: "2024-05-20", taxable: 1000, tax: 180 },
      { id: "c2", supplierGstin: A, supplierName: "Sharma and Company", invoiceNumber: "SHARMA-2024-45", invoiceDate: "22-05-2024", taxable: 15000, tax: 2700 },
      { id: "c3", supplierGstin: A, invoiceNumber: "SHARMA/2024/046", invoiceDate: "2024-05-23", taxable: 16000, tax: 2880 },
    ],
    expect: { verdict: "matched", matchedId: "c2" },
  },
  {
    name: "ambiguous — two equally plausible",
    why: "bill '100' vs candidates '100/A' and '100/B', same vendor+amount — cannot tell which",
    bill: { vendorGstin: A, invoiceNumber: "100", invoiceDate: "2024-05-05", taxable: 5000, tax: 900, total: 5900 },
    candidates: [
      { id: "c1", supplierGstin: A, invoiceNumber: "100/A", invoiceDate: "2024-05-05", taxable: 5000, tax: 900 },
      { id: "c2", supplierGstin: A, invoiceNumber: "100/B", invoiceDate: "2024-05-05", taxable: 5000, tax: 900 },
    ],
    expect: { verdict: "unsure" },
    accept: ["no_match"],
  },
  {
    name: "value mismatch — same number+GSTIN, very different amount",
    why: "should NOT confidently match when amounts are 5x apart, even with same number",
    bill: { vendorGstin: A, invoiceNumber: "VM-9", invoiceDate: "2024-05-05", taxable: 50000, tax: 9000, total: 59000 },
    candidates: [{ id: "c1", supplierGstin: A, invoiceNumber: "VM-9", invoiceDate: "2024-05-05", taxable: 10000, tax: 1800 }],
    expect: { verdict: "unsure" },
    accept: ["no_match"],
  },
  {
    name: "revision suffix — borderline",
    why: "INV-77 vs INV-77-REV1 — could be the same doc or a revised one",
    bill: { vendorGstin: A, invoiceNumber: "INV-77", invoiceDate: "2024-06-10", taxable: 8000, tax: 1440, total: 9440 },
    candidates: [{ id: "c1", supplierGstin: A, invoiceNumber: "INV-77-REV1", invoiceDate: "2024-06-10", taxable: 8000, tax: 1440 }],
    expect: { verdict: "unsure" },
    accept: ["matched", "no_match"],
  },
]
