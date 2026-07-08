"use client"

// ─────────────────────────────────────────────────────────────────────────────
// REAKON AI — the footer assistant dock, shared by the owner dashboard and the
// CA portal. Click ANY element carrying a `data-ai-ref` attribute anywhere on the
// page and it becomes a reference chip in the chat: the question is answered about
// exactly that data point. Backed by /api/assistant (the read-only GST superagent).
//
// Making something referenceable costs one attribute (works from server components):
//   <tr data-ai-ref="Sunrise Metals · SM/26/1187 · ₹75,600 at risk" …>
// Optional (CA console rows): data-ai-client="<uuid>" data-ai-client-name="…" scopes
// the question to that client.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useRef, useState } from "react"
import { Sparkles, X, Send, CornerDownLeft, Trash2 } from "lucide-react"

interface Ref { label: string; clientId?: string; clientName?: string }
interface Msg { role: "user" | "assistant"; body: string }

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
  /** Raise the dock above page-level footers (e.g. the CA workspace sheet tabs). */
  bottomOffset?: string
  suggestions?: string[]
}) {
  const [open, setOpen] = useState(false)
  const [refs, setRefs] = useState<Ref[]>([])
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [q, setQ] = useState("")
  const [busy, setBusy] = useState(false)
  const [glow, setGlow] = useState(false)
  const dockRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(open)
  openRef.current = open

  // ── click-anywhere capture: [data-ai-ref] → reference chip ──────────────────
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const t = e.target as HTMLElement | null
      if (!t || dockRef.current?.contains(t)) return
      const el = t.closest<HTMLElement>("[data-ai-ref]")
      if (!el) return
      const label = (el.getAttribute("data-ai-ref") || "").trim()
      if (!label) return
      const ref: Ref = {
        label: label.slice(0, 220),
        clientId: el.getAttribute("data-ai-client") || undefined,
        clientName: el.getAttribute("data-ai-client-name") || undefined,
      }
      setRefs((prev) => {
        if (prev.some((r) => r.label === ref.label)) return prev
        return [...prev.slice(-3), ref] // keep at most 4
      })
      // visual pulse on the source element + on the dock pill
      const prevShadow = el.style.boxShadow
      el.style.transition = "box-shadow .25s ease"
      el.style.boxShadow = "inset 0 0 0 2px rgba(16,185,129,.55)"
      setTimeout(() => { el.style.boxShadow = prevShadow }, 650)
      setGlow(true)
      setTimeout(() => setGlow(false), 900)
    }
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [msgs, busy, open])

  const effectiveClientId = clientId ?? [...refs].reverse().find((r) => r.clientId)?.clientId ?? null
  const scopeName = clientName ?? [...refs].reverse().find((r) => r.clientName)?.clientName ?? null

  const ask = useCallback(async (text: string) => {
    const question = text.trim()
    if (!question || busy) return
    setQ("")
    setMsgs((m) => [...m, { role: "user", body: question }])
    setBusy(true)
    try {
      if (demo) {
        await new Promise((r) => setTimeout(r, 700))
        setMsgs((m) => [...m, { role: "assistant", body: "This is the demo console — in your live Reakon account I answer from the client's real GSTR-2A/2B, reconciliation, IMS and deadline data.\n\nSign in (or book a call from the signup page) to try it on real numbers." }])
        return
      }
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          refs: refs.map((r) => (r.clientName ? `${r.clientName}: ${r.label}` : r.label)),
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
  }, [busy, demo, refs, msgs, mode, effectiveClientId])

  const defaultSuggestions = mode === "ca"
    ? ["Why is their ITC at risk?", "What should they do before the next deadline?", "Summarise this client's GST health"]
    : ["Why is my ITC at risk?", "What's due next and what happens if I miss it?", "Which vendors haven't filed my invoices?"]
  const sugg = suggestions ?? defaultSuggestions

  return (
    <div ref={dockRef} className="fixed right-5 z-50 font-sans" style={{ bottom: bottomOffset }}>
      {/* expanded panel */}
      {open && (
        <div className="mb-3 flex w-[min(400px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[0_8px_40px_-8px_rgba(16,24,40,0.28)]">
          {/* header */}
          <div className="flex items-center gap-2.5 border-b border-gray-100 bg-gray-950 px-4 py-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10">
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="text-sm font-semibold text-white">Reakon AI</p>
              <p className="truncate text-[11px] text-gray-400">
                {demo ? "demo mode" : scopeName ? `about ${scopeName}` : mode === "ca" ? "click a client, then ask" : "answers from your live GST data"}
              </p>
            </div>
            <div className="ml-auto flex items-center gap-1">
              {msgs.length > 0 && (
                <button onClick={() => { setMsgs([]); setRefs([]) }} title="Clear chat" className="rounded-md p-1.5 text-gray-500 hover:bg-white/10 hover:text-gray-300"><Trash2 className="h-3.5 w-3.5" /></button>
              )}
              <button onClick={() => setOpen(false)} className="rounded-md p-1.5 text-gray-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
          </div>

          {/* messages */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" style={{ maxHeight: "min(420px, 55vh)" }}>
            {msgs.length === 0 && (
              <div className="py-2">
                <p className="text-sm text-gray-600">
                  {mode === "ca"
                    ? "Ask about any client — click a row anywhere and I'll use it as the reference."
                    : "Ask anything about your GST — click any number on the dashboard and I'll use it as the reference."}
                </p>
                <div className="mt-3 flex flex-col items-start gap-1.5">
                  {sugg.map((s) => (
                    <button key={s} onClick={() => ask(s)} className="rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-left text-xs text-gray-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${m.role === "user" ? "rounded-br-sm bg-gray-900 text-white" : "rounded-bl-sm bg-gray-100 text-gray-800"}`}>
                  {m.body}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex justify-start">
                <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-sm bg-gray-100 px-3.5 py-2.5">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:0ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:300ms]" />
                </div>
              </div>
            )}
          </div>

          {/* reference chips */}
          {refs.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-gray-100 bg-emerald-50/50 px-3 py-2">
              {refs.map((r) => (
                <span key={r.label} className="inline-flex max-w-full items-center gap-1 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[11px] text-emerald-900">
                  <Sparkles className="h-3 w-3 flex-shrink-0 text-emerald-500" />
                  <span className="truncate" style={{ maxWidth: "260px" }}>{r.clientName ? `${r.clientName} · ` : ""}{r.label}</span>
                  <button onClick={() => setRefs((p) => p.filter((x) => x.label !== r.label))} className="text-emerald-400 hover:text-emerald-700"><X className="h-3 w-3" /></button>
                </span>
              ))}
            </div>
          )}

          {/* input */}
          <div className="flex items-center gap-2 border-t border-gray-100 px-3 py-2.5">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && ask(q)}
              placeholder={refs.length ? "Ask about the selected data…" : "Ask Reakon AI…"}
              className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
              autoFocus
            />
            <button onClick={() => ask(q)} disabled={busy || !q.trim()} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-gray-900 text-white transition-opacity hover:opacity-90 disabled:opacity-30">
              {q.trim() ? <Send className="h-3.5 w-3.5" /> : <CornerDownLeft className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      )}

      {/* collapsed pill */}
      <button
        onClick={() => setOpen((v) => !v)}
        className={`group ml-auto flex items-center gap-2 rounded-full bg-gray-950 py-2.5 pl-3.5 pr-4 text-white shadow-[0_6px_24px_-6px_rgba(16,24,40,0.45)] transition-all hover:shadow-[0_8px_32px_-6px_rgba(16,185,129,0.45)] ${glow ? "ring-2 ring-emerald-400 ring-offset-2" : ""}`}
        style={{ display: open ? "none" : "flex" }}
        aria-label="Open Reakon AI"
      >
        <Sparkles className="h-4 w-4 text-emerald-400 transition-transform group-hover:scale-110" />
        <span className="text-sm font-medium">Reakon AI</span>
        {refs.length > 0 && (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1 text-[11px] font-semibold text-white">{refs.length}</span>
        )}
      </button>
    </div>
  )
}
