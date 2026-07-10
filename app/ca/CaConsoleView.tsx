"use client"

// ─────────────────────────────────────────────────────────────────────────────
// REAKON — CA CONSOLE (demo)
// A CA's whole book on one screen, as a fast "AI spreadsheet": every client, their
// GST health, claimable vs at-risk ITC, deadlines, IMS and reconciliation — dense,
// sortable, filterable, with a natural-language command bar and a drill-in drawer.
// Standalone surface (no client dashboard chrome). Synthetic data for the demo.
// ─────────────────────────────────────────────────────────────────────────────

import { useMemo, useState } from "react"
import {
  Search, Copy, Check, X, ExternalLink, Download, SlidersHorizontal,
  AlertTriangle, CheckCircle2, Clock, Users, ShieldCheck, ChevronRight, ArrowUpDown,
  ArrowUp, ArrowDown, Gift, FileSpreadsheet,
} from "lucide-react"
import { buildTallyPurchaseXml, type TallyPurchaseVoucher } from "@/lib/tally/export"
import AssistantDock from "@/app/_components/AssistantDock"
import type { CaClientRow, CaInfo, CaPendingRequest } from "@/lib/ca/portal"

// ── types ────────────────────────────────────────────────────────────────────
type Health = "healthy" | "watch" | "at_risk"
type Client = CaClientRow


// ── format helpers ───────────────────────────────────────────────────────────
function inr(n: number): string {
  return "₹" + Math.round(n).toLocaleString("en-IN")
}
function inrCompact(n: number): string {
  if (Math.abs(n) >= 1e7) return "₹" + (n / 1e7).toFixed(2).replace(/\.00$/, "") + "Cr"
  if (Math.abs(n) >= 1e5) return "₹" + (n / 1e5).toFixed(2).replace(/\.00$/, "") + "L"
  if (Math.abs(n) >= 1e3) return "₹" + (n / 1e3).toFixed(0) + "k"
  return "₹" + n
}
const HEALTH_TONE: Record<Health, { dot: string; text: string; bg: string; label: string }> = {
  healthy: { dot: "bg-emerald-500", text: "text-emerald-700", bg: "bg-emerald-50", label: "Healthy" },
  watch: { dot: "bg-amber-500", text: "text-amber-700", bg: "bg-amber-50", label: "Watch" },
  at_risk: { dot: "bg-red-500", text: "text-red-700", bg: "bg-red-50", label: "At risk" },
}
function deadlineTone(days: number): string {
  if (days < 0) return "text-red-700 font-semibold"
  if (days <= 3) return "text-red-600"
  if (days <= 7) return "text-amber-600"
  return "text-gray-600"
}
function deadlineText(days: number): string {
  if (days < 0) return `${Math.abs(days)}d overdue`
  if (days === 0) return "today"
  if (days === 1) return "tomorrow"
  return `in ${days}d`
}

// ── natural-language command interpreter (client-side, demo) ──────────────────
interface Interp { predicate: (c: Client) => boolean; chip: string }
function interpret(q: string): Interp | null {
  const s = q.trim().toLowerCase()
  if (!s) return null
  const numMatch = s.match(/([\d,]+)\s*(k|l|lakh|cr)?/)
  let threshold = 0
  if (numMatch && /(risk|over|above|more than|>)/.test(s)) {
    threshold = Number(numMatch[1].replace(/,/g, ""))
    const unit = numMatch[2]
    if (unit === "k") threshold *= 1e3
    else if (unit === "l" || unit === "lakh") threshold *= 1e5
    else if (unit === "cr") threshold *= 1e7
  }
  if (/(at ?risk|risk)/.test(s) && threshold > 0) return { predicate: (c) => c.atRisk >= threshold, chip: `At-risk ITC ≥ ${inrCompact(threshold)}` }
  if (/(3b|filing|behind|overdue|not filed|pending 3b)/.test(s)) return { predicate: (c) => c.filingBehind, chip: "Filing behind" }
  if (/(deadline|due|this week|soon|cutoff)/.test(s)) return { predicate: (c) => c.deadlineDays <= 7, chip: "Deadline ≤ 7 days" }
  if (/ims/.test(s)) return { predicate: (c) => c.ims > 0, chip: "IMS pending" }
  if (/(clean|no exception|reconciled)/.test(s)) return { predicate: (c) => c.reconExceptions === 0, chip: "Reconciled clean" }
  if (/(healthy|good|green)/.test(s)) return { predicate: (c) => c.health === "healthy", chip: "Healthy" }
  if (/(at ?risk|red|danger)/.test(s)) return { predicate: (c) => c.health === "at_risk", chip: "At risk" }
  if (/(referr|my code|attributed|via)/.test(s)) return { predicate: (c) => c.viaReferral, chip: "Via your referral" }
  const states = ["maharashtra", "gujarat", "karnataka", "delhi", "tamil nadu", "haryana", "uttar pradesh", "west bengal", "rajasthan", "telangana"]
  const st = states.find((x) => s.includes(x))
  if (st) return { predicate: (c) => c.state.toLowerCase() === st, chip: `State: ${st.replace(/\b\w/g, (m) => m.toUpperCase())}` }
  return { predicate: (c) => (c.name + " " + c.gstin).toLowerCase().includes(s), chip: `“${q.trim()}”` }
}

// ── columns ──────────────────────────────────────────────────────────────────
type ColKey = "health" | "claimable" | "atRisk" | "unclaimed" | "deadline" | "ims" | "recon" | "state" | "sync"
const OPTIONAL_COLS: { key: ColKey; label: string; default: boolean }[] = [
  { key: "state", label: "State", default: true },
  { key: "claimable", label: "Claimable ITC", default: true },
  { key: "atRisk", label: "At-risk ITC", default: true },
  { key: "unclaimed", label: "Unclaimed", default: false },
  { key: "deadline", label: "Next deadline", default: true },
  { key: "ims", label: "IMS", default: true },
  { key: "recon", label: "Recon", default: true },
  { key: "sync", label: "Last sync", default: false },
]
type SortKey = "name" | "score" | "claimable" | "atRisk" | "unclaimed" | "deadline" | "ims" | "recon"

function Sparkline({ data, tone }: { data: number[]; tone: string }) {
  const min = Math.min(...data), max = Math.max(...data)
  const range = max - min || 1
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 56},${16 - ((v - min) / range) * 14 - 1}`).join(" ")
  return (
    <svg width="56" height="16" className="overflow-visible">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" className={tone} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function CaConsoleView({ clients, ca, isDemo, pending = [], clientBasePath = "/ca" }: { clients: CaClientRow[]; ca: CaInfo; isDemo: boolean; pending?: CaPendingRequest[]; clientBasePath?: string }) {
  const [query, setQuery] = useState("")
  const [reqs, setReqs] = useState<CaPendingRequest[]>(pending)
  const [quick, setQuick] = useState<string | null>(null)
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "atRisk", dir: "desc" })
  const [cols, setCols] = useState<Record<ColKey, boolean>>(
    () => Object.fromEntries(OPTIONAL_COLS.map((c) => [c.key, c.default])) as Record<ColKey, boolean>,
  )
  const [colMenu, setColMenu] = useState(false)
  const [selected, setSelected] = useState<Client | null>(null)
  const [copied, setCopied] = useState(false)

  const interp = useMemo(() => interpret(query), [query])

  const QUICK: { key: string; label: string; pred: (c: Client) => boolean }[] = [
    { key: "atrisk", label: "At-risk ITC", pred: (c) => c.atRisk > 0 },
    { key: "behind", label: "Filing behind", pred: (c) => c.filingBehind },
    { key: "deadline", label: "Deadline ≤ 7d", pred: (c) => c.deadlineDays <= 7 },
    { key: "ims", label: "IMS pending", pred: (c) => c.ims > 0 },
    { key: "clean", label: "Reconciled clean", pred: (c) => c.reconExceptions === 0 },
  ]

  const rows = useMemo(() => {
    let out = clients.slice()
    if (interp) out = out.filter(interp.predicate)
    if (quick) out = out.filter(QUICK.find((q) => q.key === quick)!.pred)
    const dir = sort.dir === "asc" ? 1 : -1
    const val = (c: Client): number | string => {
      switch (sort.key) {
        case "name": return c.name
        case "deadline": return c.deadlineDays
        case "recon": return c.reconExceptions
        default: return c[sort.key] as number
      }
    }
    out.sort((a, b) => {
      const va = val(a), vb = val(b)
      if (typeof va === "string") return (va as string).localeCompare(vb as string) * dir
      return ((va as number) - (vb as number)) * dir
    })
    return out
  }, [interp, quick, sort]) // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => {
    const t = { clients: clients.length, claimable: 0, atRisk: 0, unclaimed: 0, dueSoon: 0, ims: 0, referral: 0 }
    for (const c of clients) {
      t.claimable += c.claimable; t.atRisk += c.atRisk; t.unclaimed += c.unclaimed
      if (c.deadlineDays <= 7) t.dueSoon++
      t.ims += c.ims
      if (c.viaReferral) t.referral++
    }
    return t
  }, [])

  const insight = useMemo(() => {
    const urgent = clients.filter((c) => c.atRisk > 0 && c.deadlineDays <= 7)
    const sum = urgent.reduce((s, c) => s + c.atRisk, 0)
    return `${urgent.length} clients have ${inrCompact(sum)} of ITC at risk and a deadline within 7 days — chase these first.`
  }, [])

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" }))
  }
  function copyCode() {
    navigator.clipboard?.writeText(ca.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) })
  }
  async function actOnRequest(linkId: string, action: "approve" | "reject") {
    setReqs((r) => r.filter((x) => x.linkId !== linkId)) // optimistic
    try {
      await fetch("/api/ca/requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ linkId, action }) })
      if (action === "approve") location.reload() // pull the newly-linked client into the book
    } catch { /* left removed optimistically; a refresh re-syncs */ }
  }
  function exportCsv() {
    const head = ["Client", "GSTIN", "State", "Health", "Score", "Claimable", "AtRisk", "Unclaimed", "NextDeadline", "DeadlineDays", "IMS", "ReconExceptions"]
    const lines = rows.map((c) => [c.name, c.gstin, c.state, HEALTH_TONE[c.health].label, c.score, c.claimable, c.atRisk, c.unclaimed, c.deadlineLabel, c.deadlineDays, c.ims, c.reconExceptions].join(","))
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a"); a.href = url; a.download = "reakon-portfolio.csv"; a.click(); URL.revokeObjectURL(url)
  }

  const sortIcon = (key: SortKey) =>
    sort.key !== key ? <ArrowUpDown className="h-3 w-3 text-gray-300" /> : sort.dir === "asc" ? <ArrowUp className="h-3 w-3 text-gray-600" /> : <ArrowDown className="h-3 w-3 text-gray-600" />

  const showCol = (k: ColKey) => cols[k]

  return (
    <div className="min-h-screen font-sans text-gray-900" style={{ background: "radial-gradient(900px 380px at 100% 0%, rgba(16,185,129,0.06), transparent 60%), linear-gradient(180deg,#fafafa,#ffffff 55%)" }}>
      {/* top bar */}
      <header className="sticky top-0 z-30 border-b border-gray-200/70 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center gap-4 px-5 py-3">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/reakon-ai-mark.png" alt="Reakon" className="h-6 w-6 flex-shrink-0 object-contain" />
            <span className="ml-1 rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-500">CA Console</span>
          </div>
          <div className="ml-auto flex items-center gap-3">
            {/* referral code */}
            <button onClick={copyCode} className="group flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm transition-colors hover:border-gray-300 hover:bg-gray-50">
              <Gift className="h-3.5 w-3.5 text-emerald-600" />
              <span className="text-gray-400">Referral</span>
              <span className="font-mono font-semibold tracking-tight text-gray-900">{ca.code}</span>
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-gray-400 group-hover:text-gray-600" />}
            </button>
            <div className="flex items-center gap-2 pl-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-900 text-xs font-semibold text-white">{(ca.name || ca.firm || "CA").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</div>
              <div className="hidden sm:block leading-tight">
                <p className="text-sm font-medium">{ca.name || ca.firm}</p>
                <p className="text-[11px] text-gray-500">{ca.firm}</p>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 py-6">
        {/* title */}
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">Your book</h1>
              {isDemo && <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">Demo data</span>}
            </div>
            <p className="mt-0.5 text-sm text-gray-500">{ca.firm} · {totals.clients} clients · {totals.referral} via your referral code</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={exportCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            {/* Not wired to real invites yet — reuses the referral-code copy action so the
               click does something useful (copy code to share) instead of being a no-op. */}
            <button onClick={copyCode} className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />} {copied ? "Copied!" : "Invite client"}
            </button>
          </div>
        </div>

        {/* summary strip */}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Tile label="Clients" value={String(totals.clients)} icon={<Users className="h-4 w-4 text-gray-400" />} sub={`${totals.referral} via referral`} />
          <Tile label="ITC protected" value={inrCompact(totals.claimable)} icon={<ShieldCheck className="h-4 w-4 text-emerald-500" />} tone="emerald" />
          <Tile label="At-risk ITC" value={inrCompact(totals.atRisk)} icon={<AlertTriangle className="h-4 w-4 text-red-500" />} tone="red" sub="across the book" />
          <Tile label="Deadlines ≤ 7d" value={String(totals.dueSoon)} icon={<Clock className="h-4 w-4 text-amber-500" />} tone="amber" />
          <Tile label="IMS to action" value={String(totals.ims)} icon={<FileSpreadsheet className="h-4 w-4 text-blue-500" />} tone="blue" />
        </div>

        {/* pending link requests (CA approval handshake) */}
        {reqs.length > 0 && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <p className="mb-2.5 flex items-center gap-1.5 text-sm font-semibold text-amber-900">
              <Clock className="h-4 w-4" /> {reqs.length} client{reqs.length === 1 ? "" : "s"} asked to link you
            </p>
            <div className="space-y-2">
              {reqs.map((r) => (
                <div key={r.linkId} className="flex items-center justify-between gap-3 rounded-lg border border-amber-100 bg-white px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900">{r.clientName}</p>
                    {r.clientGstin && <p className="truncate font-mono text-[11px] text-gray-400">{r.clientGstin}</p>}
                  </div>
                  <div className="flex flex-shrink-0 gap-2">
                    <button onClick={() => actOnRequest(r.linkId, "approve")} className="inline-flex items-center gap-1 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"><Check className="h-3 w-3" /> Approve</button>
                    <button onClick={() => actOnRequest(r.linkId, "reject")} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"><X className="h-3 w-3" /> Decline</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AI insight */}
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-2.5">
          <img src="/reakon-ai-mark.png" alt="" className="mt-0.5 h-4 w-4 flex-shrink-0 object-contain" />
          <p className="text-sm text-emerald-900">{insight}</p>
        </div>

        {/* command bar */}
        <div className="mb-3 flex flex-col gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 shadow-sm focus-within:border-gray-400">
            <img src="/reakon-ai-mark.png" alt="" className="h-4 w-4 flex-shrink-0 object-contain" />
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setQuick(null) }}
              placeholder='Ask your book — e.g. "at risk over 1 lakh", "filing behind", "IMS pending", "Gujarat"'
              className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
            />
            {query && (
              <button onClick={() => setQuery("")} className="text-gray-400 hover:text-gray-600"><X className="h-4 w-4" /></button>
            )}
            <div className="relative">
              <button onClick={() => setColMenu((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50">
                <SlidersHorizontal className="h-3.5 w-3.5" /> Columns
              </button>
              {colMenu && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setColMenu(false)} />
                  <div className="absolute right-0 z-20 mt-2 w-48 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg">
                    {OPTIONAL_COLS.map((c) => (
                      <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:bg-gray-50">
                        <input type="checkbox" checked={cols[c.key]} onChange={() => setCols((s) => ({ ...s, [c.key]: !s[c.key] }))} className="accent-gray-900" />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
          {/* quick chips + active interpretation */}
          <div className="flex flex-wrap items-center gap-2">
            {interp && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-3 py-1 text-xs font-medium text-white">
                {interp.chip} · {rows.length}
                <button onClick={() => setQuery("")}><X className="h-3 w-3" /></button>
              </span>
            )}
            {!interp && QUICK.map((q) => (
              <button
                key={q.key}
                onClick={() => setQuick(quick === q.key ? null : q.key)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${quick === q.key ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50"}`}
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        {/* the sheet */}
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50/80 text-left">
                  <Th onClick={() => toggleSort("name")} className="sticky left-0 bg-gray-50/80 pl-4">Client {sortIcon("name")}</Th>
                  {showCol("state") && <Th>State</Th>}
                  <Th onClick={() => toggleSort("score")}>Health {sortIcon("score")}</Th>
                  {showCol("claimable") && <Th onClick={() => toggleSort("claimable")} className="justify-end">Claimable {sortIcon("claimable")}</Th>}
                  {showCol("atRisk") && <Th onClick={() => toggleSort("atRisk")} className="justify-end">At-risk {sortIcon("atRisk")}</Th>}
                  {showCol("unclaimed") && <Th onClick={() => toggleSort("unclaimed")} className="justify-end">Unclaimed {sortIcon("unclaimed")}</Th>}
                  {showCol("deadline") && <Th onClick={() => toggleSort("deadline")}>Next deadline {sortIcon("deadline")}</Th>}
                  {showCol("ims") && <Th onClick={() => toggleSort("ims")} className="justify-center">IMS {sortIcon("ims")}</Th>}
                  {showCol("recon") && <Th onClick={() => toggleSort("recon")} className="justify-center">Recon {sortIcon("recon")}</Th>}
                  {showCol("sync") && <Th>Synced</Th>}
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const h = HEALTH_TONE[c.health]
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelected(c)}
                      data-ai-ref={`health ${c.score}/100 (${c.health}), claimable ${inrCompact(c.claimable)}, at-risk ${c.atRisk > 0 ? inrCompact(c.atRisk) : "nil"}, unclaimed ${c.unclaimed > 0 ? inrCompact(c.unclaimed) : "nil"}, next deadline ${c.deadlineLabel} ${deadlineText(c.deadlineDays)}, ${c.ims} IMS pending, ${c.reconExceptions} recon exceptions`}
                      data-ai-client={c.id}
                      data-ai-client-name={c.name}
                      className="group cursor-pointer border-b border-gray-100 last:border-0 hover:bg-gray-50/70"
                    >
                      <td className="sticky left-0 z-[1] bg-white pl-4 pr-3 py-2.5 group-hover:bg-gray-50/70">
                        <div className="flex items-center gap-2.5">
                          <span className={`h-2 w-2 flex-shrink-0 rounded-full ${h.dot}`} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-gray-900">{c.name}</p>
                            <p className="truncate font-mono text-[11px] text-gray-400">{c.gstin}</p>
                          </div>
                          {c.viaReferral && <Gift className="h-3 w-3 flex-shrink-0 text-emerald-400" />}
                        </div>
                      </td>
                      {showCol("state") && <td className="px-3 py-2.5 text-gray-600">{c.state}</td>}
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-gray-100">
                            <div className={`h-full rounded-full ${c.health === "healthy" ? "bg-emerald-500" : c.health === "watch" ? "bg-amber-500" : "bg-red-500"}`} style={{ width: `${c.score}%` }} />
                          </div>
                          <span className={`text-xs font-medium ${h.text}`}>{c.score}</span>
                        </div>
                      </td>
                      {showCol("claimable") && (
                        <td className="px-3 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {c.trend.length >= 2 && <span className="text-emerald-600"><Sparkline data={c.trend} tone="text-emerald-500" /></span>}
                            <span className="tabular-nums font-medium">{inrCompact(c.claimable)}</span>
                          </div>
                        </td>
                      )}
                      {showCol("atRisk") && <td className={`px-3 py-2.5 text-right tabular-nums font-medium ${c.atRisk > 0 ? "text-red-600" : "text-gray-300"}`}>{c.atRisk > 0 ? inrCompact(c.atRisk) : "—"}</td>}
                      {showCol("unclaimed") && <td className={`px-3 py-2.5 text-right tabular-nums ${c.unclaimed > 0 ? "text-amber-700" : "text-gray-300"}`}>{c.unclaimed > 0 ? inrCompact(c.unclaimed) : "—"}</td>}
                      {showCol("deadline") && (
                        <td className="px-3 py-2.5">
                          <div className="flex flex-col leading-tight">
                            <span className="text-gray-700">{c.deadlineLabel}</span>
                            <span className={`text-xs ${deadlineTone(c.deadlineDays)}`}>{deadlineText(c.deadlineDays)}</span>
                          </div>
                        </td>
                      )}
                      {showCol("ims") && <td className="px-3 py-2.5 text-center">{c.ims > 0 ? <span className="inline-flex min-w-[22px] justify-center rounded-full bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-700">{c.ims}</span> : <span className="text-gray-300">—</span>}</td>}
                      {showCol("recon") && <td className="px-3 py-2.5 text-center">{c.reconExceptions > 0 ? <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700"><AlertTriangle className="h-3 w-3" />{c.reconExceptions}</span> : <CheckCircle2 className="mx-auto h-4 w-4 text-emerald-500" />}</td>}
                      {showCol("sync") && <td className="px-3 py-2.5 text-xs text-gray-400">{c.lastSync}</td>}
                      <td className="pr-3 text-right"><ChevronRight className="h-4 w-4 text-gray-300 group-hover:text-gray-500" /></td>
                    </tr>
                  )
                })}
                {rows.length === 0 && (
                  <tr><td colSpan={12} className="px-4 py-12 text-center text-sm text-gray-400">
                    {clients.length === 0
                      ? <>No clients linked yet — share your code <span className="font-mono font-semibold text-gray-600">{ca.code}</span> so a client can add it.</>
                      : "No clients match. Try a different filter."}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs text-gray-400">
            <span>Showing {rows.length} of {clients.length} clients</span>
            <span>Click any row to drill in</span>
          </div>
        </div>
      </main>

      {selected && <DrillDrawer client={selected} onClose={() => setSelected(null)} isDemo={isDemo} clientBasePath={clientBasePath} />}

      {/* Reakon AI — click any client row, then ask about them */}
      <AssistantDock mode="ca" demo={isDemo} />
    </div>
  )
}

function Tile({ label, value, sub, icon, tone = "gray" }: { label: string; value: string; sub?: string; icon?: React.ReactNode; tone?: "gray" | "emerald" | "red" | "amber" | "blue" }) {
  const toneCls = { gray: "text-gray-900", emerald: "text-emerald-700", red: "text-red-700", amber: "text-amber-700", blue: "text-blue-700" }[tone]
  return (
    <div className="cursor-pointer rounded-2xl border border-gray-100 bg-white px-4 py-3.5" style={{ boxShadow: "0 1px 3px rgba(16,24,40,0.05),0 10px 28px -10px rgba(16,24,40,0.10)" }} data-ai-ref={`Across the book — ${label}: ${value}${sub ? ` (${sub})` : ""}`} title="Click to reference in Reakon AI">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
        {icon}
      </div>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${toneCls}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-gray-400">{sub}</p>}
    </div>
  )
}

function Th({ children, onClick, className = "" }: { children: React.ReactNode; onClick?: () => void; className?: string }) {
  return (
    <th className={`px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-gray-500 ${onClick ? "cursor-pointer select-none" : ""} ${className}`} onClick={onClick}>
      <span className={`inline-flex items-center gap-1 ${className.includes("justify-end") ? "justify-end" : className.includes("justify-center") ? "justify-center" : ""}`}>{children}</span>
    </th>
  )
}

// A small synthetic reconciled purchase register for the demo download (3 vendors,
// 18% intra-state GST) derived from the client's claimable ITC.
function demoRegister(c: Client): TallyPurchaseVoucher[] {
  const vendors = [
    { name: "Meridian Inputs Pvt Ltd", gstin: "27AABCM1234K1Z9", state: "Maharashtra" },
    { name: "Shakti Raw Materials", gstin: "24AAKCS5678L1Z3", state: "Gujarat" },
    { name: "Orion Components LLP", gstin: "29AAECO9012M1Z7", state: "Karnataka" },
  ]
  const taxablePer = Math.max(10000, Math.round(c.claimable / 0.18 / 3 / 100) * 100)
  return vendors.map((v, i) => {
    const t = i === 2 ? Math.round(taxablePer * 0.6) : taxablePer
    const half = Math.round(t * 0.09)
    return {
      invoiceNo: `${v.name.split(" ")[0].toUpperCase()}/26-27/${101 + i}`,
      dateISO: `2026-05-${String(6 + i * 7).padStart(2, "0")}`,
      vendorName: v.name, vendorGstin: v.gstin, vendorState: v.state,
      taxable: t, cgst: half, sgst: half, igst: 0, cess: 0, total: t + half * 2,
    }
  })
}

function downloadBlob(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url)
}

function DrillDrawer({ client: c, onClose, isDemo, clientBasePath }: { client: Client; onClose: () => void; isDemo: boolean; clientBasePath: string }) {
  const h = HEALTH_TONE[c.health]
  const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  const exportTally = () => {
    const xml = buildTallyPurchaseXml(demoRegister(c), { companyName: c.name })
    downloadBlob(`reakon-tally-${slug}.xml`, xml, "application/xml")
  }
  const exportRegisterCsv = () => {
    const head = "Invoice,Date,Vendor,GSTIN,Taxable,CGST,SGST,IGST,Total"
    const lines = demoRegister(c).map((v) => [v.invoiceNo, v.dateISO, v.vendorName, v.vendorGstin, v.taxable, v.cgst, v.sgst, v.igst, v.total].join(","))
    downloadBlob(`reakon-register-${slug}.csv`, [head, ...lines].join("\n"), "text/csv")
  }
  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-gray-900/20 backdrop-blur-[1px]" onClick={onClose} />
      <div className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-gray-200 bg-white shadow-2xl">
        <div className="sticky top-0 flex items-start justify-between border-b border-gray-100 bg-white px-5 py-4">
          <div className="flex items-start gap-3">
            <span className={`mt-1 h-2.5 w-2.5 rounded-full ${h.dot}`} />
            <div>
              <h2 className="text-lg font-semibold leading-tight">{c.name}</h2>
              <p className="font-mono text-xs text-gray-400">{c.gstin} · {c.state}</p>
              <span className={`mt-1.5 inline-flex items-center gap-1 rounded-full ${h.bg} px-2 py-0.5 text-xs font-medium ${h.text}`}>{h.label} · {c.score}/100</span>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 space-y-4 px-5 py-5">
          <div className="grid grid-cols-2 gap-3">
            <Mini label="Claimable ITC" value={inr(c.claimable)} tone="text-emerald-700" />
            <Mini label="At-risk ITC" value={c.atRisk > 0 ? inr(c.atRisk) : "—"} tone={c.atRisk > 0 ? "text-red-700" : "text-gray-400"} />
            <Mini label="Unclaimed" value={c.unclaimed > 0 ? inr(c.unclaimed) : "—"} tone="text-amber-700" />
            <Mini label="Next deadline" value={c.deadlineLabel} sub={deadlineText(c.deadlineDays)} tone="text-gray-900" />
          </div>

          {(c.atRisk > 0 || c.filingBehind) && (
            <div className="rounded-xl border border-red-100 bg-red-50/60 p-4">
              <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-red-800"><AlertTriangle className="h-4 w-4" /> Needs attention</p>
              <ul className="space-y-1.5 text-sm text-red-900/90">
                {c.filingBehind && <li>• {c.deadlineLabel} {c.deadlineDays < 0 ? `overdue by ${Math.abs(c.deadlineDays)} days` : `due ${deadlineText(c.deadlineDays)}`} — a pending 3B pauses their 2B.</li>}
                {c.atRisk > 0 && <li>• {inr(c.atRisk)} of ITC at risk — {c.reconExceptions} reconciliation exception{c.reconExceptions === 1 ? "" : "s"} from vendors who haven't filed.</li>}
                {c.ims > 0 && <li>• {c.ims} IMS invoice{c.ims === 1 ? "" : "s"} awaiting accept/reject before the cutoff.</li>}
              </ul>
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Reconciled purchase register</p>
            {isDemo ? (
              <>
                <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3 text-sm text-gray-600">
                  Reakon has matched this client's purchases against their 2B/2A. Export the clean, reconciled entries straight into Tally — no re-entry.
                </div>
                {/* Demo-only: these buttons export a synthetic register (demoRegister), not this
                   client's real data. Safe here because the console is clearly marked demo. */}
                <div className="mt-2.5 flex gap-2">
                  <button onClick={exportTally} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90">
                    <Download className="h-3.5 w-3.5" /> Export to Tally (.xml)
                  </button>
                  <button onClick={exportRegisterCsv} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                    <FileSpreadsheet className="h-3.5 w-3.5" /> CSV
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3 text-sm text-gray-600">
                  Open this client's full workspace to export their real, reconciled purchase register.
                </div>
                {/* This drawer only has portfolio-summary data for real clients — no real
                   per-invoice register to export here. Send them to the workspace that has it. */}
                <a href={`${clientBasePath}/client/${c.id}`} className="mt-2.5 flex items-center justify-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90">
                  <ExternalLink className="h-3.5 w-3.5" /> Open full workspace to export real data
                </a>
              </>
            )}
          </div>

          <a href={`${clientBasePath}/client/${c.id}`} className="flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50">
            Open {c.name.split(" ")[0]}'s full workspace <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  )
}

function Mini({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: string }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`mt-0.5 text-base font-semibold tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400">{sub}</p>}
    </div>
  )
}
