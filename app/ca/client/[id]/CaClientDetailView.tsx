"use client"

// A CA's workspace for ONE client — their full GST picture as an actual spreadsheet:
// row-number gutter, column letters, gridlines, blank filler rows, and worksheet tabs
// along the bottom, Excel-style. Tabs read as a narrative: what needs attention
// (Reconciliation) → who's causing it (Vendors) → what to claim (ITC Summary) → the
// two sides of truth (2B Register + Purchase Register) → mandatory actions (IMS) →
// time pressure (Deadlines) → reference (Documents).
// Data: lib/ca/portal getCaClientDetail (real, auth-gated) or the demo set.

import { useMemo, useState } from "react"
import { ArrowLeft, Search, Download, AlertTriangle, Clock, ShieldCheck, Inbox, GitCompareArrows, X } from "lucide-react"
import Link from "next/link"
import type { CaClientDetail, CaClientInvoiceRow, CaDeadlineRow, CaImsRow, CaRegisterRow, CaVendorRow, CaItcRow, CaPurchaseRow, CaDocumentRow, CaSalesRow, CaReturnRow, Ca2aRow } from "@/lib/ca/portal"
import AssistantDock from "@/app/_components/AssistantDock"
import SpreadsheetGrid, { type SheetColumn } from "./SpreadsheetGrid"

function inr(n: number | null | undefined): string { return "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN") }
function inrC(n: number): string {
  if (Math.abs(n) >= 1e7) return "₹" + (n / 1e7).toFixed(2).replace(/\.00$/, "") + "Cr"
  if (Math.abs(n) >= 1e5) return "₹" + (n / 1e5).toFixed(2).replace(/\.00$/, "") + "L"
  if (Math.abs(n) >= 1e3) return "₹" + (n / 1e3).toFixed(0) + "k"
  return "₹" + Math.round(n)
}
function daysText(d: number): string { if (d < 0) return `${Math.abs(d)}d overdue`; if (d === 0) return "today"; if (d === 1) return "tomorrow"; if (d > 300) return "—"; return `in ${d}d` }
function daysTone(d: number): string { if (d < 0) return "text-red-700 font-semibold"; if (d <= 3) return "text-red-600"; if (d <= 7) return "text-amber-600"; return "text-gray-500" }
function fmtDate(s: string | null): string {
  if (!s) return "—"
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) { const [y, m, d] = s.slice(0, 10).split("-"); return `${d}-${m}-${y}` }
  return s.length > 12 ? s.slice(0, 11) : s
}
const BUCKET: Record<string, string> = {
  at_risk: "bg-red-100 text-red-700", attention: "bg-amber-100 text-amber-700",
  review: "bg-blue-100 text-blue-700", unbooked: "bg-slate-200 text-slate-600", duplicate: "bg-gray-200 text-gray-500",
  matched: "bg-emerald-100 text-emerald-700",
}

const VENDOR_TONE: Record<string, string> = {
  at_risk: "bg-red-100 text-red-700", blocked: "bg-slate-200 text-slate-600",
  unbooked_only: "bg-amber-100 text-amber-700", ok: "bg-emerald-100 text-emerald-700",
}
const ITC_TONE: Record<string, string> = {
  claimable: "text-emerald-700 font-semibold", recoverable: "text-blue-700 font-medium",
  at_risk: "text-red-600 font-medium", blocked: "text-slate-500", lost: "text-gray-400 line-through", neutral: "text-gray-800",
}
const SCENARIO_LABEL: Record<string, string> = {
  claimable: "Claimable", claimable_pending_connector: "Claimable — pending 2B",
  blocked: "Blocked — 17(5)", ineligible: "Ineligible", pending: "Pending review",
}
function scenarioLabel(s: string): string { return SCENARIO_LABEL[s] ?? s.replace(/_/g, " ") }
function FiledChip({ on }: { on: boolean }) {
  return <span className={`inline-flex rounded px-1.5 py-0.5 text-[10.5px] font-medium ${on ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>{on ? "Filed" : "Pending"}</span>
}

type TabKey = "exceptions" | "vendors" | "itc" | "returns" | "register" | "live2a" | "purchase" | "ims" | "deadlines" | "documents" | "sales"
export default function CaClientDetailView({ detail, isDemo, backHref = "/ca", backLabel = "Book", showAssistant = true, assistantMode = "ca", noGstConnection = false }: { detail: CaClientDetail; isDemo: boolean; backHref?: string; backLabel?: string; showAssistant?: boolean; assistantMode?: "ca" | "owner"; noGstConnection?: boolean }) {
  const [tab, setTab] = useState<TabKey>("exceptions")
  const [q, setQ] = useState("")
  const c = detail.client
  const s = detail.summary
  const initials = (c.name || "C").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()
  const health = s.claimable > 0 ? Math.max(20, Math.min(98, Math.round(92 - Math.min(45, (s.atRisk / s.claimable) * 100) - (s.nextDeadlineDays < 0 ? 15 : 0)))) : 70
  const healthTone = health >= 80 ? "text-emerald-700 bg-emerald-50" : health >= 55 ? "text-amber-700 bg-amber-50" : "text-red-700 bg-red-50"

  const TABS: { key: TabKey; label: string; count: number }[] = [
    { key: "exceptions", label: "Reconciliation", count: detail.rows.length },
    { key: "vendors", label: "Vendors", count: detail.vendors.length },
    { key: "itc", label: "ITC Summary", count: detail.itcSummary.length },
    { key: "returns", label: "Returns", count: detail.returns.length },
    { key: "register", label: "2B Register", count: detail.register.length },
    { key: "live2a", label: "2A Live", count: detail.live2a.length },
    { key: "purchase", label: "Purchase Register", count: detail.purchaseRegister.length },
    { key: "ims", label: "IMS", count: detail.ims.length },
    { key: "deadlines", label: "Deadlines", count: detail.deadlines.length },
    { key: "documents", label: "Documents", count: detail.documents.length },
    { key: "sales", label: "Output Invoices", count: detail.salesInvoices.length },
  ]
  const t = (v: string) => v.toLowerCase().includes(q.trim().toLowerCase())
  const exRows = useMemo(() => detail.rows.filter((r) => !q || t(r.vendor + r.gstin + r.invoiceNo + r.statusLabel)), [detail.rows, q]) // eslint-disable-line
  const dlRows = useMemo(() => detail.deadlines.filter((r) => !q || t(r.title + r.subtitle)), [detail.deadlines, q]) // eslint-disable-line
  const imsRows = useMemo(() => detail.ims.filter((r) => !q || t(r.supplier + r.gstin + r.docNumber)), [detail.ims, q]) // eslint-disable-line
  const regRows = useMemo(() => detail.register.filter((r) => !q || t(r.supplier + r.gstin + r.invoiceNo + r.period)), [detail.register, q]) // eslint-disable-line
  const vendRows = useMemo(() => detail.vendors.filter((r) => !q || t(r.name + r.gstin + r.statusLabel)), [detail.vendors, q]) // eslint-disable-line
  const itcRows = useMemo(() => detail.itcSummary.filter((r) => !q || t(r.category + r.note)), [detail.itcSummary, q]) // eslint-disable-line
  const purRows = useMemo(() => detail.purchaseRegister.filter((r) => !q || t(r.vendor + r.gstin + r.invoiceNo + r.docType)), [detail.purchaseRegister, q]) // eslint-disable-line
  const docRows = useMemo(() => detail.documents.filter((r) => !q || t(r.fileName + r.party + r.invoiceNo + r.docType + r.direction)), [detail.documents, q]) // eslint-disable-line
  const salesRows = useMemo(() => detail.salesInvoices.filter((r) => !q || t(r.buyerGstin + r.invoiceNo + r.period + r.placeOfSupply)), [detail.salesInvoices, q]) // eslint-disable-line
  const retRows = useMemo(() => detail.returns.filter((r) => !q || t(r.period + r.fy)), [detail.returns, q]) // eslint-disable-line
  const a2Rows = useMemo(() => detail.live2a.filter((r) => !q || t(r.supplier + r.gstin)), [detail.live2a, q]) // eslint-disable-line

  const exCols: SheetColumn<CaClientInvoiceRow>[] = useMemo(() => [
    { key: "status", label: "Status", width: 112, freeze: true, get: (r) => r.statusLabel, render: (r) => <span className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium ${BUCKET[r.bucket] ?? BUCKET.review}`}>{r.statusLabel}</span> },
    { key: "vendor", label: "Vendor", width: 210, freeze: true, get: (r) => r.vendor, render: (r) => <div className="leading-tight"><div className="truncate font-medium text-gray-900">{r.vendor}</div><div className="truncate font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { key: "invoice", label: "Invoice", width: 128, get: (r) => r.invoiceNo, render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.invoiceNo}</span> },
    { key: "date", label: "Date", width: 96, get: (r) => r.date, render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { key: "taxable", label: "Taxable", align: "right", width: 108, num: true, get: (r) => Number(r.taxable ?? 0), render: (r) => (r.taxable != null ? inr(r.taxable) : "—") },
    { key: "tax", label: "Tax at stake", align: "right", width: 120, num: true, get: (r) => r.tax, render: (r) => <span className={`font-medium ${r.bucket === "at_risk" ? "text-red-600" : "text-gray-800"}`}>{inr(r.tax)}</span> },
    { key: "src", label: "Src", align: "center", width: 56, get: (r) => r.source, render: (r) => <span className="text-gray-400">{r.source}</span> },
    { key: "why", label: "Why", width: 360, get: (r) => r.reasoning, render: (r) => <span className="text-[11.5px] text-gray-500">{r.reasoning}</span> },
  ], [])
  const dlCols: SheetColumn<CaDeadlineRow>[] = useMemo(() => [
    { key: "deadline", label: "Deadline", width: 320, freeze: true, get: (r) => r.title, render: (r) => <div className="leading-tight"><div className="font-medium text-gray-900">{r.title}</div><div className="text-[11px] text-gray-500">{r.subtitle}</div></div> },
    { key: "due", label: "Due", width: 100, get: (r) => r.due, render: (r) => <span className="text-gray-500">{fmtDate(r.due)}</span> },
    { key: "when", label: "When", width: 104, get: (r) => r.daysLeft, render: (r) => <span className={daysTone(r.daysLeft)}>{daysText(r.daysLeft)}</span> },
    { key: "amount", label: "Amount", align: "right", width: 120, num: true, get: (r) => Number(r.amount ?? 0), render: (r) => (r.amount ? inr(r.amount) : "—") },
  ], [])
  const imsCols: SheetColumn<CaImsRow>[] = useMemo(() => [
    { key: "supplier", label: "Supplier", width: 210, freeze: true, get: (r) => r.supplier, render: (r) => <div className="leading-tight"><div className="truncate font-medium text-gray-900">{r.supplier}</div><div className="truncate font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { key: "doc", label: "Doc", width: 128, get: (r) => r.docNumber, render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.docNumber}</span> },
    { key: "date", label: "Date", width: 96, get: (r) => r.date, render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { key: "tax", label: "Tax", align: "right", width: 108, num: true, get: (r) => r.tax, render: (r) => inr(r.tax) },
    { key: "section", label: "Section", align: "center", width: 92, get: (r) => r.section, render: (r) => <span className="uppercase text-gray-500">{r.section}</span> },
    { key: "cutoff", label: "Cutoff", width: 112, get: (r) => r.deadline ?? "", render: (r) => <span className={r.pastCutoff ? "font-medium text-red-600" : "text-gray-500"}>{r.pastCutoff ? "past cutoff" : fmtDate(r.deadline)}</span> },
  ], [])
  const regCols: SheetColumn<CaRegisterRow>[] = useMemo(() => [
    { key: "supplier", label: "Supplier", width: 210, freeze: true, get: (r) => r.supplier, render: (r) => <div className="leading-tight"><div className="truncate font-medium text-gray-900">{r.supplier}</div><div className="truncate font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { key: "invoice", label: "Invoice", width: 128, get: (r) => r.invoiceNo, render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.invoiceNo}</span> },
    { key: "date", label: "Date", width: 96, get: (r) => r.date, render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { key: "period", label: "Period", width: 96, get: (r) => r.period, render: (r) => <span className="text-gray-500">{r.period}</span> },
    { key: "taxable", label: "Taxable", align: "right", width: 120, num: true, get: (r) => r.taxable, render: (r) => inr(r.taxable) },
    { key: "tax", label: "Tax", align: "right", width: 120, num: true, get: (r) => r.tax, render: (r) => <span className="font-medium text-gray-900">{inr(r.tax)}</span> },
    { key: "itc", label: "ITC", align: "center", width: 92, get: (r) => (r.itcAvailable ? "available" : "blocked"), render: (r) => <span className={r.itcAvailable ? "text-emerald-600" : "text-gray-400"}>{r.itcAvailable ? "available" : "blocked"}</span> },
  ], [])
  const vendCols: SheetColumn<CaVendorRow>[] = useMemo(() => [
    { key: "vendor", label: "Vendor", width: 220, freeze: true, get: (r) => r.name, render: (r) => <div className="leading-tight"><div className="truncate font-medium text-gray-900">{r.name}</div><div className="truncate font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { key: "status", label: "Status", width: 128, get: (r) => r.statusLabel, render: (r) => <span className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium ${VENDOR_TONE[r.status] ?? VENDOR_TONE.ok}`}>{r.statusLabel}</span> },
    { key: "invoices", label: "Invoices", align: "right", width: 88, num: true, get: (r) => r.invoices, render: (r) => r.invoices },
    { key: "total", label: "Total tax", align: "right", width: 116, num: true, get: (r) => r.totalTax, render: (r) => inr(r.totalTax) },
    { key: "atrisk", label: "At risk", align: "right", width: 116, num: true, get: (r) => r.atRiskTax, render: (r) => <span className={r.atRiskTax > 0 ? "font-medium text-red-600" : "text-gray-400"}>{r.atRiskTax > 0 ? inr(r.atRiskTax) : "—"}</span> },
    { key: "blocked", label: "Blocked", align: "right", width: 108, num: true, get: (r) => r.blockedTax, render: (r) => <span className={r.blockedTax > 0 ? "text-slate-500" : "text-gray-300"}>{r.blockedTax > 0 ? inr(r.blockedTax) : "—"}</span> },
    { key: "unbooked", label: "Unbooked", align: "center", width: 88, num: true, get: (r) => r.unbooked, render: (r) => r.unbooked || "—" },
    { key: "matched", label: "Matched", align: "center", width: 88, num: true, get: (r) => r.matched, render: (r) => <span className="text-emerald-600">{r.matched || "—"}</span> },
    { key: "last", label: "Last activity", width: 116, get: (r) => r.lastActivity, render: (r) => <span className="text-gray-500">{r.lastActivity}</span> },
  ], [])
  const itcCols: SheetColumn<CaItcRow>[] = useMemo(() => [
    { key: "category", label: "Category", width: 270, freeze: true, get: (r) => r.category, render: (r) => <span className={`font-medium ${r.tone === "claimable" ? "text-emerald-800" : r.tone === "neutral" ? "text-gray-900" : "text-gray-700"}`}>{r.category}</span> },
    { key: "amount", label: "Amount", align: "right", width: 140, num: true, get: (r) => r.amount, render: (r) => <span className={ITC_TONE[r.tone] ?? ITC_TONE.neutral}>{r.amount < 0 ? `(${inr(Math.abs(r.amount))})` : inr(r.amount)}</span> },
    { key: "count", label: "Count", align: "center", width: 80, get: (r) => r.count ?? "", render: (r) => (r.count != null ? r.count : "—") },
    { key: "note", label: "Note", width: 440, get: (r) => r.note, render: (r) => <span className="text-[11.5px] text-gray-500">{r.note}</span> },
  ], [])
  const purCols: SheetColumn<CaPurchaseRow>[] = useMemo(() => [
    { key: "vendor", label: "Vendor", width: 210, freeze: true, get: (r) => r.vendor, render: (r) => <div className="leading-tight"><div className="truncate font-medium text-gray-900">{r.vendor}</div><div className="truncate font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { key: "invoice", label: "Invoice", width: 128, get: (r) => r.invoiceNo, render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.invoiceNo}</span> },
    { key: "date", label: "Date", width: 96, get: (r) => r.date, render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { key: "type", label: "Type", width: 100, get: (r) => r.docType, render: (r) => <span className="capitalize text-gray-500">{r.docType}</span> },
    { key: "taxable", label: "Taxable", align: "right", width: 120, num: true, get: (r) => r.taxable, render: (r) => inr(r.taxable) },
    { key: "tax", label: "Tax", align: "right", width: 110, num: true, get: (r) => r.tax, render: (r) => <span className="font-medium text-gray-900">{inr(r.tax)}</span> },
    { key: "itcamt", label: "ITC claimable", align: "right", width: 120, num: true, get: (r) => r.itcAmount, render: (r) => <span className={r.itcAmount > 0 ? "text-emerald-700" : "text-gray-400"}>{r.itcAmount > 0 ? inr(r.itcAmount) : "—"}</span> },
    { key: "scenario", label: "ITC status", width: 190, get: (r) => r.itcScenario, render: (r) => <span className="text-[11px] text-gray-500">{scenarioLabel(r.itcScenario)}</span> },
  ], [])
  const docCols: SheetColumn<CaDocumentRow>[] = useMemo(() => [
    { key: "file", label: "File", width: 210, freeze: true, get: (r) => r.fileName, render: (r) => <span className="block truncate font-medium text-gray-800">{r.fileName}</span> },
    { key: "type", label: "Type", width: 116, get: (r) => r.docType, render: (r) => <span className="capitalize text-gray-600">{r.docType}</span> },
    { key: "dir", label: "Direction", align: "center", width: 100, get: (r) => r.direction, render: (r) => <span className={`inline-flex rounded px-1.5 py-0.5 text-[10.5px] font-medium capitalize ${r.direction === "sales" ? "bg-violet-100 text-violet-700" : r.direction === "purchase" ? "bg-sky-100 text-sky-700" : "bg-gray-100 text-gray-500"}`}>{r.direction}</span> },
    { key: "party", label: "Party", width: 190, get: (r) => r.party, render: (r) => <span className="truncate text-gray-700">{r.party}</span> },
    { key: "invoice", label: "Invoice", width: 120, get: (r) => r.invoiceNo, render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.invoiceNo}</span> },
    { key: "date", label: "Date", width: 96, get: (r) => r.date, render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { key: "amount", label: "Amount", align: "right", width: 120, num: true, get: (r) => r.amount, render: (r) => inr(r.amount) },
    { key: "source", label: "Source", align: "center", width: 100, get: (r) => r.source, render: (r) => <span className="capitalize text-gray-500">{r.source}</span> },
    { key: "status", label: "Status", align: "center", width: 96, get: (r) => r.status, render: (r) => <span className={r.status === "done" ? "text-emerald-600" : r.status === "failed" ? "text-red-600" : "text-amber-600"}>{r.status}</span> },
    { key: "uploaded", label: "Uploaded", width: 104, get: (r) => r.uploaded, render: (r) => <span className="text-gray-400">{fmtDate(r.uploaded)}</span> },
  ], [])
  const salesCols: SheetColumn<CaSalesRow>[] = useMemo(() => [
    { key: "invoice", label: "Invoice", width: 128, freeze: true, get: (r) => r.invoiceNo, render: (r) => <span className="font-mono text-[11px] font-medium text-gray-700">{r.invoiceNo}</span> },
    { key: "buyer", label: "Buyer GSTIN", width: 168, freeze: true, get: (r) => r.buyerGstin, render: (r) => <span className="font-mono text-[11px] text-gray-600">{r.buyerGstin}</span> },
    { key: "date", label: "Date", width: 96, get: (r) => r.date, render: (r) => <span className="text-gray-500">{fmtDate(r.date)}</span> },
    { key: "period", label: "Period", width: 96, get: (r) => r.period, render: (r) => <span className="text-gray-500">{r.period}</span> },
    { key: "pos", label: "Place of supply", width: 150, get: (r) => r.placeOfSupply, render: (r) => <span className="text-gray-600">{r.placeOfSupply}</span> },
    { key: "taxable", label: "Taxable", align: "right", width: 120, num: true, get: (r) => r.taxable, render: (r) => inr(r.taxable) },
    { key: "igst", label: "IGST", align: "right", width: 104, num: true, get: (r) => r.igst, render: (r) => (r.igst ? inr(r.igst) : "—") },
    { key: "cgst", label: "CGST", align: "right", width: 104, num: true, get: (r) => r.cgst, render: (r) => (r.cgst ? inr(r.cgst) : "—") },
    { key: "sgst", label: "SGST", align: "right", width: 104, num: true, get: (r) => r.sgst, render: (r) => (r.sgst ? inr(r.sgst) : "—") },
    { key: "tax", label: "Total tax", align: "right", width: 116, num: true, get: (r) => r.tax, render: (r) => <span className="font-medium text-gray-900">{inr(r.tax)}</span> },
    { key: "value", label: "Invoice value", align: "right", width: 128, num: true, get: (r) => r.invoiceValue, render: (r) => inr(r.invoiceValue) },
  ], [])
  const retCols: SheetColumn<CaReturnRow>[] = useMemo(() => [
    { key: "period", label: "Period", width: 108, freeze: true, get: (r) => r.period, render: (r) => <span className="font-medium text-gray-800">{r.period}</span> },
    { key: "fy", label: "FY", width: 90, get: (r) => r.fy, render: (r) => <span className="text-gray-500">{r.fy}</span> },
    { key: "g1", label: "GSTR-1", align: "center", width: 100, get: (r) => (r.gstr1Filed ? "filed" : "pending"), render: (r) => <FiledChip on={r.gstr1Filed} /> },
    { key: "outtaxable", label: "Outward taxable", align: "right", width: 138, num: true, get: (r) => r.outwardTaxable, render: (r) => inr(r.outwardTaxable) },
    { key: "otax", label: "Output tax", align: "right", width: 118, num: true, get: (r) => r.outputTax, render: (r) => inr(r.outputTax) },
    { key: "g3b", label: "GSTR-3B", align: "center", width: 100, get: (r) => (r.gstr3bFiled ? "filed" : "pending"), render: (r) => <FiledChip on={r.gstr3bFiled} /> },
    { key: "claimed", label: "ITC claimed", align: "right", width: 122, num: true, get: (r) => r.claimedItc, render: (r) => inr(r.claimedItc) },
    { key: "avail", label: "2B ITC available", align: "right", width: 138, num: true, get: (r) => r.itcAvailable, render: (r) => inr(r.itcAvailable) },
    { key: "docs", label: "Docs", align: "center", width: 74, num: true, get: (r) => r.docs, render: (r) => r.docs || "—" },
  ], [])
  const a2Cols: SheetColumn<Ca2aRow>[] = useMemo(() => [
    { key: "supplier", label: "Supplier", width: 220, freeze: true, get: (r) => r.supplier, render: (r) => <div className="leading-tight"><div className="truncate font-medium text-gray-900">{r.supplier}</div><div className="truncate font-mono text-[10px] text-gray-400">{r.gstin}</div></div> },
    { key: "invoices", label: "Invoices", align: "right", width: 96, num: true, get: (r) => r.invoices, render: (r) => r.invoices },
    { key: "taxable", label: "Taxable", align: "right", width: 122, num: true, get: (r) => r.taxable, render: (r) => inr(r.taxable) },
    { key: "tax", label: "Tax", align: "right", width: 118, num: true, get: (r) => r.tax, render: (r) => <span className="font-medium text-gray-900">{inr(r.tax)}</span> },
    { key: "lastfiled", label: "Last filed", width: 120, get: (r) => r.lastFiled, render: (r) => <span className="text-gray-500">{fmtDate(r.lastFiled)}</span> },
  ], [])
  function exportCsv() {
    const esc = (v: unknown) => {
      let str = String(v ?? "")
      if (/^[=+\-@]/.test(str.trim())) str = "'" + str
      return `"${str.replace(/"/g, '""')}"`
    }
    let head: string[] = [], lines: string[] = []
    if (tab === "exceptions") { head = ["Status", "Vendor", "GSTIN", "Invoice", "Date", "Taxable", "Tax", "Source", "Why"]; lines = exRows.map((r) => [r.statusLabel, r.vendor, r.gstin, r.invoiceNo, r.date, r.taxable ?? "", r.tax, r.source, r.reasoning].map(esc).join(",")) }
    else if (tab === "deadlines") { head = ["Deadline", "Detail", "Due", "DaysLeft", "Amount"]; lines = dlRows.map((r) => [r.title, r.subtitle, fmtDate(r.due), r.daysLeft, r.amount ?? ""].map(esc).join(",")) }
    else if (tab === "ims") { head = ["Supplier", "GSTIN", "Doc", "Date", "Tax", "Section", "Cutoff"]; lines = imsRows.map((r) => [r.supplier, r.gstin, r.docNumber, r.date, r.tax, r.section, fmtDate(r.deadline)].map(esc).join(",")) }
    else if (tab === "vendors") { head = ["Vendor", "GSTIN", "Status", "Invoices", "Total tax", "At risk", "Blocked", "Unbooked", "Matched", "Last activity"]; lines = vendRows.map((r) => [r.name, r.gstin, r.statusLabel, r.invoices, r.totalTax, r.atRiskTax, r.blockedTax, r.unbooked, r.matched, r.lastActivity].map(esc).join(",")) }
    else if (tab === "itc") { head = ["Category", "Amount", "Count", "Note"]; lines = itcRows.map((r) => [r.category, r.amount, r.count ?? "", r.note].map(esc).join(",")) }
    else if (tab === "purchase") { head = ["Vendor", "GSTIN", "Invoice", "Date", "Type", "Taxable", "Tax", "ITC claimable", "ITC status"]; lines = purRows.map((r) => [r.vendor, r.gstin, r.invoiceNo, r.date, r.docType, r.taxable, r.tax, r.itcAmount, scenarioLabel(r.itcScenario)].map(esc).join(",")) }
    else if (tab === "documents") { head = ["File", "Type", "Direction", "Party", "Invoice", "Date", "Amount", "Source", "Status", "Uploaded"]; lines = docRows.map((r) => [r.fileName, r.docType, r.direction, r.party, r.invoiceNo, r.date, r.amount, r.source, r.status, r.uploaded].map(esc).join(",")) }
    else if (tab === "sales") { head = ["Invoice", "Buyer GSTIN", "Date", "Period", "Place of supply", "Taxable", "IGST", "CGST", "SGST", "Total tax", "Invoice value"]; lines = salesRows.map((r) => [r.invoiceNo, r.buyerGstin, r.date, r.period, r.placeOfSupply, r.taxable, r.igst, r.cgst, r.sgst, r.tax, r.invoiceValue].map(esc).join(",")) }
    else if (tab === "returns") { head = ["Period", "FY", "GSTR-1", "Outward taxable", "Output tax", "GSTR-3B", "ITC claimed", "2B ITC available", "Docs"]; lines = retRows.map((r) => [r.period, r.fy, r.gstr1Filed ? "Filed" : "Pending", r.outwardTaxable, r.outputTax, r.gstr3bFiled ? "Filed" : "Pending", r.claimedItc, r.itcAvailable, r.docs].map(esc).join(",")) }
    else if (tab === "live2a") { head = ["Supplier", "GSTIN", "Invoices", "Taxable", "Tax", "Last filed"]; lines = a2Rows.map((r) => [r.supplier, r.gstin, r.invoices, r.taxable, r.tax, r.lastFiled].map(esc).join(",")) }
    else { head = ["Supplier", "GSTIN", "Invoice", "Date", "Period", "Taxable", "Tax", "ITC"]; lines = regRows.map((r) => [r.supplier, r.gstin, r.invoiceNo, r.date, r.period, r.taxable, r.tax, r.itcAvailable ? "available" : "blocked"].map(esc).join(",")) }
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" })
    const url = URL.createObjectURL(blob); const a = document.createElement("a")
    a.href = url; a.download = `reakon-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${tab}.csv`; a.click(); URL.revokeObjectURL(url)
  }
  const active = TABS.find((x) => x.key === tab)!
  const COUNTS: Record<TabKey, number> = { exceptions: exRows.length, vendors: vendRows.length, itc: itcRows.length, returns: retRows.length, register: regRows.length, live2a: a2Rows.length, purchase: purRows.length, ims: imsRows.length, deadlines: dlRows.length, documents: docRows.length, sales: salesRows.length }
  const shown = COUNTS[tab]

  return (
    <div className="flex min-h-screen flex-col font-sans text-gray-900" style={{ background: "#f3f4f6" }}>
      {/* app bar */}
      <header className="flex items-center gap-2 border-b border-gray-300 bg-white px-5 py-2.5 sm:gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/reakon-ai-mark.png" alt="Reakon" className="h-6 w-6 flex-shrink-0 object-contain" />
        <span className="h-4 w-px bg-gray-200" />
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft className="h-4 w-4" /> {backLabel}</Link>
        <span className="text-gray-300">/</span>
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gray-900 text-[11px] font-semibold text-white">{initials}</span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold">{c.name}{isDemo && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">Demo</span>}</p>
          <p className="truncate font-mono text-[11px] text-gray-400">{c.gstin} · {c.state}</p>
        </div>
        <span className={`ml-2 hidden rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline ${healthTone}`}>Health {health}</span>
        <button onClick={exportCsv} className="ml-auto inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Download className="h-3.5 w-3.5 flex-shrink-0" /> <span className="whitespace-nowrap">Export sheet</span>
        </button>
      </header>

      {noGstConnection && (
        <div className="mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-gray-300 bg-white px-4 py-3">
          <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5" />
          </span>
          <p className="text-sm text-gray-600">Connect your GST account to see live data here.</p>
          <Link href="/dashboard/connectors" className="ml-auto inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Connect GST
          </Link>
        </div>
      )}

      {/* KPI band */}
      <div className="grid grid-cols-1 gap-px border-b border-gray-300 bg-gray-300 sm:grid-cols-5">
        <Kpi label="Claimable ITC" value={inrC(s.claimable)} tone="text-emerald-700" icon={<ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />} />
        <Kpi label="At-risk ITC" value={s.atRisk > 0 ? inrC(s.atRisk) : "—"} tone="text-red-700" icon={<AlertTriangle className="h-3.5 w-3.5 text-red-500" />} />
        <Kpi label="Unclaimed" value={s.unclaimed > 0 ? inrC(s.unclaimed) : "—"} tone="text-amber-700" icon={<Inbox className="h-3.5 w-3.5 text-amber-500" />} />
        <Kpi label="Reconciled" value={`${Math.round(s.reconciledPct)}%`} tone="text-gray-900" icon={<GitCompareArrows className="h-3.5 w-3.5 text-gray-400" />} sub={`${s.matched} matched`} />
        <Kpi label="Next deadline" value={s.nextDeadline} tone="text-gray-900" icon={<Clock className="h-3.5 w-3.5 text-gray-400" />} sub={daysText(s.nextDeadlineDays)} />
      </div>

      {/* toolbar: sheet name + search (formula-bar-ish) */}
      <div className="flex items-center gap-3 border-b border-gray-300 bg-[#f9fafb] px-4 py-1.5">
        <span className="text-xs font-semibold text-gray-600">{active.label}</span>
        <span className="rounded bg-gray-200 px-1.5 text-[11px] text-gray-500">{shown} rows</span>
        <div className="ml-auto flex w-64 items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2 py-1">
          <Search className="h-3.5 w-3.5 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" className="w-full bg-transparent text-[13px] outline-none placeholder:text-gray-400" />
          {q && <button onClick={() => setQ("")} className="text-gray-400 hover:text-gray-600"><X className="h-3.5 w-3.5" /></button>}
        </div>
      </div>

      {/* the sheet — every row is click-to-reference for Reakon AI */}
      <div className="flex-1 bg-white">
        {tab === "exceptions" && <SpreadsheetGrid columns={exCols} rows={exRows} rowAttrs={(r) => ({ "data-ai-ref": `${r.statusLabel}: ${r.vendor} (${r.gstin}) invoice ${r.invoiceNo} dated ${fmtDate(r.date)}, tax at stake ${inr(r.tax)}${r.taxable != null ? `, taxable ${inr(r.taxable)}` : ""} — ${r.reasoning}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "vendors" && <SpreadsheetGrid columns={vendCols} rows={vendRows} rowAttrs={(r) => ({ "data-ai-ref": `Vendor ${r.name} (${r.gstin}) — ${r.statusLabel}: ${r.invoices} invoices, total tax ${inr(r.totalTax)}${r.atRiskTax > 0 ? `, ${inr(r.atRiskTax)} at risk` : ""}${r.blockedTax > 0 ? `, ${inr(r.blockedTax)} blocked` : ""}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "itc" && <SpreadsheetGrid columns={itcCols} rows={itcRows} rowAttrs={(r) => ({ "data-ai-ref": `ITC — ${r.category}: ${r.amount < 0 ? "(" + inr(Math.abs(r.amount)) + ")" : inr(r.amount)}${r.count != null ? ` across ${r.count}` : ""}. ${r.note}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "returns" && <SpreadsheetGrid columns={retCols} rows={retRows} rowAttrs={(r) => ({ "data-ai-ref": `${r.period} filing — GSTR-1 ${r.gstr1Filed ? "filed" : "PENDING"}, GSTR-3B ${r.gstr3bFiled ? "filed" : "PENDING"}; outward taxable ${inr(r.outwardTaxable)}, output tax ${inr(r.outputTax)}, ITC claimed ${inr(r.claimedItc)}, 2B ITC available ${inr(r.itcAvailable)}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "register" && <SpreadsheetGrid columns={regCols} rows={regRows} rowAttrs={(r) => ({ "data-ai-ref": `2B invoice ${r.invoiceNo} from ${r.supplier} (${r.gstin}), ${r.period}, taxable ${inr(r.taxable)}, tax ${inr(r.tax)}, ITC ${r.itcAvailable ? "available" : "blocked"}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "live2a" && <SpreadsheetGrid columns={a2Cols} rows={a2Rows} rowAttrs={(r) => ({ "data-ai-ref": `2A Live supplier ${r.supplier} (${r.gstin}) — ${r.invoices} invoices, taxable ${inr(r.taxable)}, tax ${inr(r.tax)}, last filed ${fmtDate(r.lastFiled)}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "purchase" && <SpreadsheetGrid columns={purCols} rows={purRows} rowAttrs={(r) => ({ "data-ai-ref": `Purchase bill ${r.invoiceNo} from ${r.vendor} (${r.gstin}) dated ${fmtDate(r.date)}, taxable ${inr(r.taxable)}, tax ${inr(r.tax)}, ITC ${scenarioLabel(r.itcScenario)}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "ims" && <SpreadsheetGrid columns={imsCols} rows={imsRows} rowAttrs={(r) => ({ "data-ai-ref": `IMS invoice ${r.docNumber} from ${r.supplier} (${r.gstin}), tax ${inr(r.tax)}, ${r.pastCutoff ? "PAST the deemed-acceptance cutoff" : `cutoff ${fmtDate(r.deadline)}`}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "deadlines" && <SpreadsheetGrid columns={dlCols} rows={dlRows} rowAttrs={(r) => ({ "data-ai-ref": `Deadline: ${r.title} — due ${fmtDate(r.due)} (${daysText(r.daysLeft)})${r.amount ? `, ${inr(r.amount)} at stake` : ""}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "documents" && <SpreadsheetGrid columns={docCols} rows={docRows} rowAttrs={(r) => ({ "data-ai-ref": `Document ${r.fileName} (${r.docType}, ${r.direction}) — ${r.party}, invoice ${r.invoiceNo} dated ${fmtDate(r.date)}, amount ${inr(r.amount)}, via ${r.source}, status ${r.status}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
        {tab === "sales" && <SpreadsheetGrid columns={salesCols} rows={salesRows} rowAttrs={(r) => ({ "data-ai-ref": `Output tax invoice ${r.invoiceNo} to ${r.buyerGstin} dated ${fmtDate(r.date)} (${r.period}), place of supply ${r.placeOfSupply}, taxable ${inr(r.taxable)}, tax ${inr(r.tax)}, invoice value ${inr(r.invoiceValue)}`, "data-ai-client": c.id, "data-ai-client-name": c.name })} />}
      </div>

      {/* worksheet tabs (Excel-style, bottom) — scroll horizontally if they don't fit */}
      <div className="sticky bottom-0 z-30 flex items-end border-t border-gray-300 bg-[#f0f1f0] px-2 pt-1" style={{ paddingBottom: "max(0.25rem, env(safe-area-inset-bottom))" }}>
        <div className="relative min-w-0 flex-1">
          <div className="flex items-end gap-0.5 overflow-x-auto pb-px">
            {TABS.map((x) => {
              const on = tab === x.key
              return (
                <button key={x.key} onClick={() => { setTab(x.key); setQ("") }}
                  className={`-mb-px flex-shrink-0 whitespace-nowrap rounded-t-md border px-3.5 py-1.5 text-xs font-medium transition-colors ${on ? "border-gray-300 border-b-white border-t-2 border-t-[#217346] bg-white text-[#1a5c38]" : "border-transparent text-gray-500 hover:bg-gray-200/70"}`}>
                  {x.label} <span className={`ml-1 rounded px-1 text-[10px] ${on ? "bg-[#e6f2ea] text-[#217346]" : "bg-gray-200 text-gray-500"}`}>{x.count}</span>
                </button>
              )
            })}
          </div>
          <div className="pointer-events-none absolute bottom-0 right-0 top-0 w-8 bg-gradient-to-l from-[#f0f1f0] to-transparent" />
        </div>
        {detail.lastRun && <span className="ml-auto hidden flex-shrink-0 whitespace-nowrap px-2 py-1.5 text-[11px] text-gray-400 sm:inline">reconciled {fmtDate(detail.lastRun)}</span>}
      </div>

      {/* Reakon AI — footer dock; every sheet row + KPI is click-to-reference */}
      {showAssistant && (assistantMode === "owner"
        ? <AssistantDock mode="owner" demo={isDemo} bottomOffset="3.4rem" />
        : <AssistantDock mode="ca" clientId={c.id} clientName={c.name} demo={isDemo} bottomOffset="3.4rem" />)}
    </div>
  )
}

function Kpi({ label, value, sub, tone, icon }: { label: string; value: string; sub?: string; tone: string; icon: React.ReactNode }) {
  return (
    <div className="cursor-pointer bg-white px-4 py-2.5" data-ai-ref={`${label}: ${value}${sub ? ` (${sub})` : ""}`} title="Click to reference in Reakon AI">
      <div className="flex items-center justify-between"><p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{label}</p>{icon}</div>
      <p className={`mt-0.5 text-lg font-semibold tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="text-[11px] text-gray-400">{sub}</p>}
    </div>
  )
}
