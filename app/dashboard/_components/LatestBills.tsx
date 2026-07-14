import Link from "next/link"
import {
  FileText,
  ArrowUpRight,
  ShieldCheck,
  ShieldAlert,
  Ban,
  ArrowLeftRight,
  Copy,
  Clock,
  type LucideIcon,
} from "lucide-react"
import { inr } from "@/lib/format"
import type { LatestBill } from "@/lib/documents"

const DOC_TYPE_SHORT: Record<string, string> = {
  tax_invoice: "Tax Invoice",
  bill_of_supply: "Bill of Supply",
  credit_note: "Credit Note",
  debit_note: "Debit Note",
  receipt: "Receipt",
  utility_bill: "Utility",
  other: "Document",
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
function fmtDate(s: string | null): string {
  if (!s) return ""
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  return m ? `${Number(m[3])} ${MON[Number(m[2]) - 1]} ${m[1]}` : s
}

/** Top-left status chip — mirrors the Documents card. */
function chipFor(b: LatestBill): { label: string; cls: string; Icon: LucideIcon } {
  switch (b.scenario) {
    case "blocked":
      return {
        label: b.blockedCategory ? `Blocked · ${b.blockedCategory.replace(/_/g, " ")}, §17(5)` : "Blocked · §17(5)",
        cls: "bg-red-50/95 text-red-700 border-red-200",
        Icon: Ban,
      }
    case "claimable_pending_connector":
      return { label: "Claimable", cls: "bg-emerald-50/95 text-emerald-700 border-emerald-200", Icon: ShieldCheck }
    case "reverse_charge":
      return { label: "RCM", cls: "bg-indigo-50/95 text-indigo-700 border-indigo-200", Icon: ArrowLeftRight }
    case "invalid_gstin":
    case "cancelled_gstin":
      return { label: "Needs review", cls: "bg-amber-50/95 text-amber-700 border-amber-200", Icon: ShieldAlert }
    case "duplicate":
      return { label: "Duplicate", cls: "bg-gray-50/95 text-gray-500 border-gray-200", Icon: Copy }
    case "sales_receipt":
      return { label: "Sales", cls: "bg-slate-50/95 text-slate-600 border-slate-200", Icon: ArrowLeftRight }
    case "composition":
    case "superseded":
      return { label: "No credit", cls: "bg-gray-50/95 text-gray-500 border-gray-200", Icon: Ban }
    default:
      return { label: "Captured", cls: "bg-amber-50/95 text-amber-600 border-amber-200", Icon: Clock }
  }
}

/** Money row verdict — invoice total left, ITC verdict right. */
function verdictFor(b: LatestBill): { label: string; amt: number; amtCls: string; lblCls: string } {
  const raw = b.itcAmount ?? 0
  switch (b.scenario) {
    case "blocked":
      return { label: "blocked", amt: 0, amtCls: "text-red-600", lblCls: "text-red-400" }
    case "claimable_pending_connector":
      return { label: "claimable", amt: raw, amtCls: "text-emerald-600", lblCls: "text-emerald-500" }
    case "invalid_gstin":
    case "cancelled_gstin":
      return { label: "at risk", amt: raw, amtCls: "text-amber-600", lblCls: "text-amber-400" }
    case "reverse_charge":
      return { label: "RCM", amt: raw, amtCls: "text-indigo-600", lblCls: "text-indigo-400" }
    case "duplicate":
    case "sales_receipt":
    case "composition":
    case "superseded":
      return { label: (b.scenario ?? "").replace(/_/g, " "), amt: 0, amtCls: "text-gray-400", lblCls: "text-gray-400" }
    default:
      return { label: "pending", amt: raw, amtCls: "text-amber-600", lblCls: "text-amber-400" }
  }
}

export default function LatestBills({ bills }: { bills: LatestBill[] }) {
  return (
    <div className="reveal" style={{ animationDelay: "160ms" }}>
      <div className="mb-3 flex items-center justify-between px-1">
        <h3 className="text-[15px] font-semibold text-gray-900">Latest bills</h3>
        <Link
          href="/dashboard/documents"
          className="inline-flex items-center gap-0.5 text-xs font-medium text-gray-400 transition-colors hover:text-gray-700"
        >
          View all <ArrowUpRight className="h-3 w-3" />
        </Link>
      </div>

      {bills.length === 0 ? (
        <div className="rounded-2xl border border-gray-100 bg-white px-4 py-12 text-center shadow-[0_1px_3px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.10)]">
          <p className="text-sm leading-relaxed text-gray-400">
            Forward a bill to Reakon on WhatsApp and it&apos;ll land here.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          {bills.map((b) => {
            const ui = chipFor(b)
            const v = verdictFor(b)
            return (
              <Link
                key={b.id}
                href="/dashboard/documents"
                className="group block overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.10)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_4px_14px_rgba(16,24,40,0.07),0_20px_40px_-14px_rgba(16,24,40,0.18)]"
                data-ai-ref={`Bill from ${b.vendor ?? "unknown vendor"} — ${DOC_TYPE_SHORT[b.docType ?? ""] ?? "document"}${b.invoiceNo ? `, invoice ${b.invoiceNo}` : ""}, total ${b.amount != null ? inr(b.amount) : "—"}, ${v.label} ${inr(v.amt)}`}
                title="Click to reference in Reakon AI"
              >
                {/* Thumbnail — 4:3-ish, like the Documents card */}
                <div className="relative overflow-hidden bg-gray-50" style={{ paddingTop: "68%" }}>
                  <div className="absolute inset-0">
                    {b.isImage && b.thumbUrl ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={b.thumbUrl}
                          alt=""
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        <div
                          className="absolute inset-0"
                          style={{ background: "linear-gradient(to bottom, transparent 50%, rgba(0,0,0,0.18) 100%)" }}
                        />
                      </>
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2">
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-gray-100 bg-white shadow-sm">
                          <FileText className="h-6 w-6 text-gray-300" />
                        </div>
                        <span className="text-xs font-medium text-gray-300">
                          {b.mimeType === "application/pdf" ? "PDF" : "Document"}
                        </span>
                      </div>
                    )}
                    {/* Status chip — top-left */}
                    <div className="absolute left-2.5 top-2.5 z-10">
                      <span className={`inline-flex items-center gap-1 rounded-full border py-0.5 pl-1.5 pr-2 text-[11px] font-medium backdrop-blur-sm ${ui.cls}`}>
                        <ui.Icon className="h-3 w-3 flex-shrink-0" />
                        <span className="max-w-[200px] truncate">{ui.label}</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Vendor + meta */}
                <div className="px-4 pt-3">
                  <p className="truncate text-sm font-semibold leading-tight text-gray-900">{b.vendor ?? "Document"}</p>
                  <p className="mt-0.5 truncate text-xs text-gray-400">
                    {DOC_TYPE_SHORT[b.docType ?? ""] ?? "Document"}
                    {b.invoiceNo ? ` · #${b.invoiceNo}` : ""}
                    {b.invoiceDate ? ` · ${fmtDate(b.invoiceDate)}` : ""}
                  </p>
                </div>

                {/* Money row — invoice total left, ITC verdict right */}
                <div className="mt-2 flex items-center justify-between border-t border-gray-50 px-4 pb-3.5 pt-2.5">
                  <div>
                    <p className="mb-1 text-[10px] uppercase leading-none tracking-wide text-gray-400">Invoice</p>
                    <p className="text-sm font-semibold tabular-nums text-gray-600">{b.amount != null ? inr(b.amount) : "—"}</p>
                  </div>
                  <div className="text-right">
                    <p className={`mb-1 text-[10px] font-semibold uppercase leading-none tracking-wide ${v.lblCls}`}>{v.label}</p>
                    <p className={`text-sm font-bold tabular-nums ${v.amtCls}`}>{inr(v.amt)}</p>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
