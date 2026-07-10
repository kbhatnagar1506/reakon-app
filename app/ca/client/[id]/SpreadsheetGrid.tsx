"use client"

// A real spreadsheet grid — the interaction layer that makes the CA workspace FEEL
// like Excel, not just look like one:
//   • active cell with a green border; click / drag / Shift+click to select a range
//   • keyboard: arrows move, Shift+arrows extend, Tab/Enter advance, Home/End jump,
//     Ctrl+arrows go to the edge, Ctrl/⌘+C copies the selection as TSV (pastes into Excel)
//   • click a column header to sort (asc → desc → off); drag the header border to resize
//   • a per-column filter menu (funnel icon)
//   • frozen header row + frozen leading columns (freeze:true)
//   • a status bar showing Count / Sum / Average of the selection, like Excel
//
// Columns give a raw `get` (for sort / copy / sum) and an optional `render` (display).
// `rowAttrs` lets the caller tag each row (e.g. data-ai-ref for the Reakon AI dock).

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowUp, ArrowDown, Filter, Check } from "lucide-react"

export interface SheetColumn<T> {
  key: string
  label: string
  align?: "left" | "right" | "center"
  width?: number
  num?: boolean            // numeric → included in Sum / Average
  freeze?: boolean         // frozen to the left (leading columns only)
  get: (r: T) => string | number
  render?: (r: T) => React.ReactNode
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")
const GUTTER = 40
const inrLike = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-IN") : n.toLocaleString("en-IN", { maximumFractionDigits: 2 }))

export default function SpreadsheetGrid<T>({
  columns, rows: rawRows, minRows = 22, maxHeight = "calc(100vh - 320px)", rowAttrs,
}: {
  columns: SheetColumn<T>[]
  rows: T[]
  minRows?: number
  maxHeight?: string
  rowAttrs?: (r: T, i: number) => Record<string, string | undefined>
}) {
  const [widths, setWidths] = useState<number[]>(() => columns.map((c) => c.width ?? 130))
  const [sort, setSort] = useState<{ c: number; dir: 1 | -1 } | null>(null)
  const [filters, setFilters] = useState<Record<number, string>>({})
  const [menuCol, setMenuCol] = useState<number | null>(null)
  const [active, setActive] = useState({ r: 0, c: 0 })
  const [anchor, setAnchor] = useState({ r: 0, c: 0 })
  const [copied, setCopied] = useState(0)
  const gridRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef<HTMLTableCellElement | null>(null)
  const dragging = useRef(false)
  const resize = useRef<{ c: number; startX: number; startW: number } | null>(null)

  // Keep the active cell in view during keyboard nav (block:nearest → never scrolls the page).
  useEffect(() => { activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" }) }, [active])

  // Reset per-sheet state when the columns change (tab switch).
  useEffect(() => {
    setWidths(columns.map((c) => c.width ?? 130)); setSort(null); setFilters({})
    setActive({ r: 0, c: 0 }); setAnchor({ r: 0, c: 0 }); setMenuCol(null)
  }, [columns])

  const rows = useMemo(() => {
    let out = rawRows.filter((r) => Object.entries(filters).every(([ci, f]) => !f || String(columns[+ci].get(r)).toLowerCase().includes(f.toLowerCase())))
    if (sort) {
      const col = columns[sort.c]
      out = [...out].sort((a, b) => {
        const va = col.get(a), vb = col.get(b)
        if (typeof va === "number" && typeof vb === "number") return (va - vb) * sort.dir
        return String(va).localeCompare(String(vb)) * sort.dir
      })
    }
    return out
  }, [rawRows, filters, sort, columns])

  const nRows = rows.length, nCols = columns.length
  const clampR = (r: number) => Math.max(0, Math.min(nRows - 1, r))
  const clampC = (c: number) => Math.max(0, Math.min(nCols - 1, c))
  const r0 = Math.min(active.r, anchor.r), r1 = Math.max(active.r, anchor.r)
  const c0 = Math.min(active.c, anchor.c), c1 = Math.max(active.c, anchor.c)
  const inSel = (r: number, c: number) => r >= r0 && r <= r1 && c >= c0 && c <= c1

  const select = useCallback((r: number, c: number, extend: boolean) => {
    const nr = clampR(r), nc = clampC(c)
    setActive({ r: nr, c: nc })
    if (!extend) setAnchor({ r: nr, c: nc })
    gridRef.current?.focus()
  }, [nRows, nCols]) // eslint-disable-line

  const stats = useMemo(() => {
    let count = 0, sum = 0, nums = 0
    for (let r = r0; r <= r1 && r < nRows; r++) for (let c = c0; c <= c1; c++) {
      count++
      if (columns[c]?.num) { const v = Number(columns[c].get(rows[r])); if (!Number.isNaN(v)) { sum += v; nums++ } }
    }
    return { count, sum, nums }
  }, [r0, r1, c0, c1, rows, columns, nRows])

  const copySelection = useCallback(async () => {
    const lines: string[] = []
    for (let r = r0; r <= r1 && r < nRows; r++) {
      const cells: string[] = []
      for (let c = c0; c <= c1; c++) cells.push(String(columns[c].get(rows[r])))
      lines.push(cells.join("\t"))
    }
    try { await navigator.clipboard.writeText(lines.join("\n")); setCopied(stats.count); setTimeout(() => setCopied(0), 1500) } catch { /* clipboard blocked */ }
  }, [r0, r1, c0, c1, rows, columns, nRows, stats.count])

  // Excel / Tally-style keyboard model. (Tally's data-ENTRY chords — Alt+C create,
  // Ctrl+A accept — don't map to a read-only grid; its navigation is Excel's, below.)
  const PAGE = 15
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (nRows === 0 || nCols === 0) return // nothing to select/navigate on an empty grid
    const meta = e.ctrlKey || e.metaKey
    const k = e.key
    // ── block-selection + clipboard shortcuts ──
    if (meta && (k === "c" || k === "C")) { e.preventDefault(); copySelection(); return }
    if (meta && (k === "a" || k === "A")) { e.preventDefault(); setAnchor({ r: clampR(0), c: clampC(0) }); setActive({ r: clampR(nRows - 1), c: clampC(nCols - 1) }); return } // select all
    if (k === "Escape") { e.preventDefault(); setAnchor({ ...active }); return }                                                                 // collapse to active cell
    if (k === " " && e.shiftKey && !meta) { e.preventDefault(); setAnchor({ r: clampR(r0), c: clampC(0) }); setActive({ r: clampR(r1), c: clampC(nCols - 1) }); return }          // Shift+Space → select row(s)
    if (k === " " && meta) { e.preventDefault(); setAnchor({ r: clampR(0), c: clampC(c0) }); setActive({ r: clampR(nRows - 1), c: clampC(c1) }); return }                         // Ctrl+Space → select column(s)
    // ── navigation (Shift extends the selection) ──
    let { r, c } = active
    switch (k) {
      case "ArrowUp": r = meta ? 0 : r - 1; break
      case "ArrowDown": r = meta ? nRows - 1 : r + 1; break
      case "ArrowLeft": c = meta ? 0 : c - 1; break
      case "ArrowRight": c = meta ? nCols - 1 : c + 1; break
      case "PageUp": r = Math.max(0, r - PAGE); break
      case "PageDown": r = Math.min(nRows - 1, r + PAGE); break
      case "Home": c = 0; if (meta) r = 0; break            // Ctrl+Home → A1
      case "End": c = nCols - 1; if (meta) r = nRows - 1; break // Ctrl+End → last cell
      case "Tab": { e.preventDefault(); c += e.shiftKey ? -1 : 1; if (c < 0) { c = nCols - 1; r-- } if (c >= nCols) { c = 0; r++ } select(r, c, false); return }
      case "Enter": { e.preventDefault(); r += e.shiftKey ? -1 : 1; select(r, c, false); return }
      default: return
    }
    e.preventDefault()
    select(r, c, e.shiftKey)
  }

  // column resize
  useEffect(() => {
    const move = (e: MouseEvent) => { const z = resize.current; if (!z) return; setWidths((w) => { const n = [...w]; n[z.c] = Math.max(64, z.startW + (e.clientX - z.startX)); return n }) }
    const up = () => { if (resize.current) { resize.current = null; document.body.style.cursor = "" }; dragging.current = false }
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up)
    return () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up) }
  }, [])

  const alignCls = (a?: string) => (a === "right" ? "text-right tabular-nums" : a === "center" ? "text-center" : "text-left")
  const leftOf = (c: number) => { let x = GUTTER; for (let i = 0; i < c; i++) if (columns[i].freeze) x += widths[i]; return x }
  const toggleSort = (c: number) => setSort((s) => (!s || s.c !== c ? { c, dir: 1 } : s.dir === 1 ? { c, dir: -1 } : null))
  const pad = Math.max(0, minRows - nRows)
  const HCELL = "border border-gray-300 px-2.5 py-[6px] text-[11px] font-semibold uppercase tracking-wide"

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div ref={gridRef} tabIndex={0} onKeyDown={onKeyDown} role="grid" aria-label="Spreadsheet data" className="flex-1 overflow-auto outline-none focus:ring-2 focus:ring-emerald-500" style={{ maxHeight }}>
        <table className="border-separate" style={{ borderSpacing: 0, tableLayout: "fixed" }}>
          <thead className="sticky top-0 z-30">
            {/* column letters */}
            <tr>
              <th className="sticky left-0 z-40 border border-gray-300 bg-[#eef0ee]" style={{ width: GUTTER, minWidth: GUTTER }} />
              {columns.map((col, ci) => (
                <th key={ci} className={`border border-gray-300 px-2 py-[2px] text-center text-[10px] font-normal ${ci === active.c ? "bg-[#d7ecdd] text-emerald-800" : "bg-[#eef0ee] text-gray-400"} ${col.freeze ? "sm:sticky sm:z-40" : ""}`} style={{ width: widths[ci], minWidth: widths[ci], ...(col.freeze ? { left: leftOf(ci) } : {}) }}>{LETTERS[ci]}</th>
              ))}
            </tr>
            {/* header labels: sort + filter + resize */}
            <tr>
              <th className="sticky left-0 z-40 border border-gray-300 bg-[#e3efe6]" style={{ width: GUTTER, minWidth: GUTTER }} />
              {columns.map((col, ci) => (
                <th key={ci} aria-sort={sort?.c === ci ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={`relative ${HCELL} ${ci === active.c ? "bg-[#d7ecdd] text-emerald-900" : "bg-[#eef5ee] text-gray-600"} ${col.freeze ? "sm:sticky sm:z-40" : ""}`} style={{ width: widths[ci], minWidth: widths[ci], ...(col.freeze ? { left: leftOf(ci) } : {}) }}>
                  <div className={`flex items-center gap-1 ${alignCls(col.align)}`}>
                    <button onClick={() => toggleSort(ci)} className={`flex min-w-0 flex-1 items-center gap-1 hover:text-emerald-700 ${col.align === "right" ? "justify-end" : col.align === "center" ? "justify-center" : ""}`}>
                      <span className="truncate">{col.label}</span>
                      {sort?.c === ci && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); setMenuCol((m) => (m === ci ? null : ci)) }} aria-label="Filter this column" aria-expanded={menuCol === ci} className="flex-shrink-0"><Filter className={`h-3 w-3 ${filters[ci] ? "text-emerald-600" : "text-gray-300 hover:text-gray-500"}`} /></button>
                  </div>
                  {menuCol === ci && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setMenuCol(null)} />
                      <div className="absolute right-0 top-full z-50 mt-1 w-52 rounded-lg border border-gray-200 bg-white p-2 text-left shadow-xl" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        <div className="mb-1.5 flex gap-1">
                          <button onClick={() => setSort({ c: ci, dir: 1 })} className="flex flex-1 items-center justify-center gap-1 rounded-md border border-gray-200 py-1 text-[11px] font-medium normal-case text-gray-600 hover:bg-gray-50"><ArrowUp className="h-3 w-3" /> Asc</button>
                          <button onClick={() => setSort({ c: ci, dir: -1 })} className="flex flex-1 items-center justify-center gap-1 rounded-md border border-gray-200 py-1 text-[11px] font-medium normal-case text-gray-600 hover:bg-gray-50"><ArrowDown className="h-3 w-3" /> Desc</button>
                        </div>
                        <input autoFocus value={filters[ci] ?? ""} onChange={(e) => setFilters((f) => ({ ...f, [ci]: e.target.value }))} placeholder={`Filter ${col.label.toLowerCase()}…`} className="w-full rounded-md border border-gray-200 px-2 py-1 text-[12px] normal-case tracking-normal text-gray-700 outline-none focus:border-emerald-400" />
                        {(filters[ci] || sort?.c === ci) && <button onClick={() => { setFilters((f) => { const n = { ...f }; delete n[ci]; return n }); if (sort?.c === ci) setSort(null); setMenuCol(null) }} className="mt-1.5 w-full rounded-md py-1 text-[11px] font-medium normal-case text-gray-400 hover:bg-gray-50 hover:text-gray-600">Clear</button>}
                      </div>
                    </>
                  )}
                  <span onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); resize.current = { c: ci, startX: e.clientX, startW: widths[ci] }; document.body.style.cursor = "col-resize" }} className="absolute -right-[3px] top-0 z-10 h-full w-[6px] cursor-col-resize hover:bg-emerald-400/60" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => {
              const rowSel = ri >= r0 && ri <= r1
              return (
                <tr key={ri} {...(rowAttrs ? Object.fromEntries(Object.entries(rowAttrs(row, ri)).filter(([, v]) => v != null)) : {})}>
                  <td onClick={() => { setAnchor({ r: ri, c: 0 }); setActive({ r: ri, c: nCols - 1 }); gridRef.current?.focus() }} className={`sticky left-0 z-20 cursor-pointer border border-gray-300 text-center text-[11px] leading-5 tabular-nums ${rowSel ? "bg-[#cfe8d6] font-medium text-emerald-800" : "bg-[#f7f7f7] text-gray-400"}`} style={{ width: GUTTER, minWidth: GUTTER }}>{ri + 1}</td>
                  {columns.map((col, ci) => {
                    const sel = inSel(ri, ci), isActive = active.r === ri && active.c === ci
                    return (
                      <td
                        key={ci}
                        ref={isActive ? activeRef : undefined}
                        onMouseDown={(e) => { if (e.shiftKey) { select(ri, ci, true) } else { dragging.current = true; select(ri, ci, false) } }}
                        onMouseEnter={() => { if (dragging.current) setActive({ r: ri, c: ci }) }}
                        className={`relative select-none border border-gray-200 px-2.5 py-[5px] text-[12.5px] text-gray-800 ${alignCls(col.align)} ${col.freeze ? `sm:sticky sm:z-10 ${sel ? "bg-emerald-50" : "bg-white"}` : sel ? "bg-emerald-50/80" : ""}`}
                        style={{ width: widths[ci], minWidth: widths[ci], ...(col.freeze ? { left: leftOf(ci) } : {}), ...(isActive ? { boxShadow: "inset 0 0 0 2px #217346", zIndex: 15 } : {}) }}
                      >
                        {col.render ? col.render(row) : col.get(row)}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {Array.from({ length: pad }).map((_, ri) => (
              <tr key={`p${ri}`}>
                <td className="sticky left-0 z-20 border border-gray-300 bg-[#f7f7f7] text-center text-[11px] leading-5 tabular-nums text-gray-300" style={{ width: GUTTER, minWidth: GUTTER }}>{nRows + ri + 1}</td>
                {columns.map((col, ci) => <td key={ci} className={`border border-gray-200 px-2.5 py-[5px] ${col.freeze ? "sm:sticky sm:z-10 bg-white" : ""}`} style={{ width: widths[ci], minWidth: widths[ci], ...(col.freeze ? { left: leftOf(ci) } : {}) }}>&nbsp;</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* status bar — Excel-style selection readout */}
      <div className="flex items-center gap-4 border-t border-gray-300 bg-[#f3f4f6] px-4 py-1.5 text-[11px] text-gray-500">
        {copied > 0 ? (
          <span className="flex items-center gap-1 font-medium text-emerald-700"><Check className="h-3 w-3" /> Copied {copied} cell{copied === 1 ? "" : "s"}</span>
        ) : (
          <span className="truncate text-gray-400">Arrows move · Shift+arrows / drag select · ⌘/Ctrl+A all · Shift+Space row · ⌘/Ctrl+Space col · ⌘/Ctrl+C copy · sort/filter on headers</span>
        )}
        <div className="ml-auto flex items-center gap-4 tabular-nums">
          <span>Count: <b className="font-semibold text-gray-700">{stats.count}</b></span>
          {stats.nums > 0 && <>
            <span>Sum: <b className="font-semibold text-gray-700">₹{inrLike(Math.round(stats.sum))}</b></span>
            <span>Average: <b className="font-semibold text-gray-700">₹{inrLike(Math.round(stats.sum / stats.nums))}</b></span>
          </>}
        </div>
      </div>
    </div>
  )
}
