"use client"

// ─────────────────────────────────────────────────────────────────────────────
// REAKON AI — full-screen assistant (owner dashboard + CA portal), light mode.
//
// A small footer pill opens a FULL-SCREEN takeover: first just a long centered
// search bar (~80% width) with an animated full-color gradient border that lights
// up on click/focus; once a message is sent, the conversation screen appears with
// the bar docked at the bottom.
//
// Click ANY element carrying `data-ai-ref` (even while the overlay is closed) and
// it becomes THE reference — single slot, last click wins. Optional
// data-ai-client / data-ai-client-name (CA console rows) scope the question to
// that client. Backed by /api/assistant (read-only GST superagent).
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { X, ArrowUp, Trash2 } from "lucide-react"

interface Ref { label: string; clientId?: string; clientName?: string }
interface Msg { role: "user" | "assistant"; body: string }

const GRADIENT = "linear-gradient(100deg,#f59e0b,#ef4444,#ec4899,#8b5cf6,#3b82f6,#10b981,#f59e0b)"

// Render the model's light markdown (**bold** / *bold*, "* " bullets) as JSX so raw
// asterisks never leak into the chat. Newlines are kept by the bubble's pre-wrap.
function renderRich(text: string): ReactNode {
  const bulleted = text.replace(/^[ \t]*[*-][ \t]+/gm, "• ")
  return bulleted.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g).map((p, i) => {
    const b = /^\*\*([^*]+)\*\*$/.exec(p) ?? /^\*([^*\n]+)\*$/.exec(p)
    return b ? <strong key={i} className="font-semibold">{b[1]}</strong> : <span key={i}>{p}</span>
  })
}

export default function AssistantDock({
  mode,
  clientId = null,
  clientName = null,
  demo = false,
  bottomOffset = "1.25rem",
  suggestions,
}: {
  mode: "owner" | "ca"
  clientId?: string | null
  clientName?: string | null
  demo?: boolean
  /** Raise the trigger pill above page-level footers (e.g. the CA sheet tabs). */
  bottomOffset?: string
  suggestions?: string[]
}) {
  const [open, setOpen] = useState(false)
  const [reference, setReference] = useState<Ref | null>(null) // single slot — last click wins
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [q, setQ] = useState("")
  const [busy, setBusy] = useState(false)
  const [focused, setFocused] = useState(false)
  const [flash, setFlash] = useState(false)
  const dockRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── click-anywhere capture: [data-ai-ref] → THE reference (replaces prior) ──
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const t = e.target as HTMLElement | null
      if (!t || dockRef.current?.contains(t)) return
      const el = t.closest<HTMLElement>("[data-ai-ref]")
      if (!el) return
      const label = (el.getAttribute("data-ai-ref") || "").trim()
      if (!label) return
      setReference({
        label: label.slice(0, 240),
        clientId: el.getAttribute("data-ai-client") || undefined,
        clientName: el.getAttribute("data-ai-client-name") || undefined,
      })
      el.style.transition = "box-shadow .25s ease"
      el.style.boxShadow = "inset 0 0 0 2px rgba(139,92,246,.5)"
      setTimeout(() => { el.style.boxShadow = "" }, 650)
      setFlash(true)
      if (flashTimer.current) clearTimeout(flashTimer.current)
      flashTimer.current = setTimeout(() => setFlash(false), 1400)
    }
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [])

  // Esc closes; lock page scroll while the overlay is open.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    document.addEventListener("keydown", onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev }
  }, [open])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [msgs, busy])

  const effectiveClientId = clientId ?? reference?.clientId ?? null
  const scopeName = clientName ?? reference?.clientName ?? null
  const lit = focused || flash
  const hasChat = msgs.length > 0 || busy

  const ask = useCallback(async (text: string) => {
    const question = text.trim()
    if (!question || busy) return
    setQ("")
    setOpen(true) // sending expands the bottom bar into the full-screen conversation
    setMsgs((m) => [...m, { role: "user", body: question }])
    setBusy(true)
    try {
      if (demo) {
        await new Promise((r) => setTimeout(r, 700))
        setMsgs((m) => [...m, { role: "assistant", body: "This is the demo console — in your live Reakon account I answer from the client's real GSTR-2A/2B, reconciliation, IMS and deadline data.\n\nSign in to try it on real numbers." }])
        return
      }
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          refs: reference ? [reference.clientName ? `${reference.clientName}: ${reference.label}` : reference.label] : [],
          clientId: mode === "ca" ? effectiveClientId : undefined,
          history: msgs.slice(-10),
        }),
      })
      const data = await res.json().catch(() => ({}))
      setMsgs((m) => [...m, { role: "assistant", body: res.ok ? (data.answer || "…") : (data.error || "Couldn't answer right now.") }])
    } catch {
      setMsgs((m) => [...m, { role: "assistant", body: "Couldn't reach Reakon AI — check your connection and try again." }])
    } finally {
      setBusy(false)
    }
  }, [busy, demo, reference, msgs, mode, effectiveClientId])

  const defaultSuggestions = mode === "ca"
    ? ["Why is their ITC at risk?", "What should they do before the next deadline?", "Summarise this client's GST health"]
    : ["Why is my ITC at risk?", "What's due next and what happens if I miss it?", "Which vendors haven't filed my invoices?"]
  const sugg = suggestions ?? defaultSuggestions

  // ── the search bar (shared by hero + chat modes) ─────────────────────────────
  const bar = (
    <div className="w-full">
      {reference && (
        <div className="mx-auto mb-2.5 flex w-fit max-w-full items-center gap-2 rounded-full border border-gray-200 bg-white px-3.5 py-1.5 shadow-sm">
          <img src="/reakon-ai-mark.png" alt="" className="h-3.5 w-3.5 flex-shrink-0 object-contain" />
          <span className="min-w-0 truncate text-[12.5px] text-gray-600">
            {reference.clientName ? `${reference.clientName} · ` : ""}{reference.label}
          </span>
          <button onClick={() => setReference(null)} className="flex-shrink-0 text-gray-400 hover:text-gray-700"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      <div
        className="rounded-2xl p-[2px] transition-all duration-300"
        style={lit
          ? { background: GRADIENT, backgroundSize: "300% 100%", animation: "reakon-border 3.5s linear infinite", boxShadow: "0 10px 40px -10px rgba(139,92,246,0.35)" }
          : { background: "#e5e7eb", boxShadow: "0 8px 30px -12px rgba(16,24,40,0.18)" }}
      >
        <div className="flex items-center gap-3 rounded-[14px] bg-white py-1.5 pl-5 pr-2" onMouseDown={() => setFocused(true)}>
          <img src="/reakon-ai-mark.png" alt="Reakon AI" className={`h-[18px] w-[18px] flex-shrink-0 object-contain transition-opacity ${lit ? "opacity-100" : "opacity-45"}`} />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && ask(q)}
            placeholder={reference ? "Ask about the selected data…" : demo ? "Ask Reakon AI (demo)…" : scopeName ? `Ask about ${scopeName}…` : "Ask Reakon AI anything about GST…"}
            className="w-full bg-transparent py-3 text-[15px] text-gray-900 outline-none placeholder:text-gray-400"
            autoFocus={open}
          />
          <button
            onClick={() => ask(q)}
            disabled={busy || !q.trim()}
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gray-900 text-white transition-opacity hover:opacity-90 disabled:opacity-15"
          >
            <ArrowUp className="h-4.5 w-4.5" />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div ref={dockRef} className="font-sans">
      <style>{`@keyframes reakon-border{0%{background-position:0% 50%}100%{background-position:300% 50%}}`}</style>

      {/* ── FULL-SCREEN overlay (light) ── */}
      {open && (
        <div role="dialog" aria-modal="true" aria-label="Reakon AI assistant" className="fixed inset-0 z-[60] flex flex-col" style={{ background: "radial-gradient(1000px 420px at 100% 0%, rgba(16,185,129,0.06), transparent 60%), linear-gradient(180deg,#fafafa,#ffffff 60%)" }}>
          {/* top bar */}
          <div className="flex items-center gap-3 px-6 py-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/reakon-ai-mark.png" alt="Reakon AI" className="h-8 w-8 flex-shrink-0 object-contain" />
            {(scopeName || demo) && (
              <span className="text-sm text-gray-400">{demo ? "demo mode" : `about ${scopeName}`}</span>
            )}
            <div className="ml-auto flex items-center gap-1">
              {hasChat && (
                <button onClick={() => { setMsgs([]); setReference(null) }} title="New chat" className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"><Trash2 className="h-4 w-4" /></button>
              )}
              <button onClick={() => setOpen(false)} className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-900"><X className="h-5 w-5" /></button>
            </div>
          </div>

          {!hasChat ? (
            /* ── HERO: just the long centered bar ── */
            <div className="flex flex-1 flex-col items-center justify-center px-6 pb-24">
              <div className="mb-8 text-center">
                <h1 className="text-3xl font-semibold tracking-tight text-gray-900">
                  {mode === "ca" ? "Ask about your clients." : "Ask about your GST."}
                </h1>
                <p className="mt-2 text-sm text-gray-500">
                  {mode === "ca"
                    ? "Click any row on the console and it becomes the reference — then ask."
                    : "Click any number on your dashboard and it becomes the reference — then ask."}
                </p>
              </div>
              <div className="w-[min(80%,900px)]">{bar}</div>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                {sugg.map((s) => (
                  <button key={s} onClick={() => ask(s)} className="rounded-full border border-gray-200 bg-white px-4 py-2 text-[13px] text-gray-600 shadow-sm transition-all hover:border-violet-300 hover:text-violet-700 hover:shadow">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* ── CHAT: conversation + the bar docked at the bottom ── */
            <>
              <div ref={scrollRef} className="flex-1 overflow-y-auto px-6">
                <div className="mx-auto w-[min(80%,900px)] space-y-4 pb-6 pt-2">
                  {msgs.map((m, i) => (
                    <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                      {m.role === "assistant" && (
                        <span className="mr-3 mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full" style={{ background: GRADIENT, backgroundSize: "300% 100%", animation: "reakon-border 4s linear infinite", boxShadow: "0 6px 18px -6px rgba(139,92,246,0.45)" }}>
                          <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-white"><img src="/reakon-ai-mark.png" alt="" className="h-[18px] w-[18px] object-contain" /></span>
                        </span>
                      )}
                      <div className={`max-w-[78%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed ${m.role === "user" ? "rounded-br-md bg-gray-900 text-white" : "rounded-bl-md border border-gray-100 bg-white text-gray-800 shadow-sm"}`}>
                        {m.role === "assistant" ? renderRich(m.body) : m.body}
                      </div>
                    </div>
                  ))}
                  {busy && (
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full" style={{ background: GRADIENT, backgroundSize: "300% 100%", animation: "reakon-border 2.5s linear infinite", boxShadow: "0 6px 18px -6px rgba(139,92,246,0.45)" }}>
                        <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-white"><img src="/reakon-ai-mark.png" alt="" className="h-[18px] w-[18px] object-contain" /></span>
                      </span>
                      <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-gray-100 bg-white px-4 py-3 shadow-sm">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-900 [animation-delay:0ms]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-900 [animation-delay:150ms]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-900 [animation-delay:300ms]" />
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="px-6 pb-6 pt-2">
                <div className="mx-auto w-[min(80%,900px)]">{bar}</div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── docked bottom search bar (collapsed state) ── */}
      {!open && (
        <div className="fixed left-1/2 z-50 w-[min(80%,760px)] -translate-x-1/2" style={{ bottom: `calc(${bottomOffset} + env(safe-area-inset-bottom))` }}>
          {bar}
        </div>
      )}
    </div>
  )
}
