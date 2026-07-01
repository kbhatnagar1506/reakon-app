"use client"

// Lightweight toast system for the dashboard. A single provider mounted in the
// layout exposes useToast(); any client component calls toast.success(...) etc.
// No dependencies — pure React context + a fixed-position stack.

import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from "lucide-react"

type ToastKind = "success" | "error" | "warning" | "info"

interface Toast {
  id: number
  kind: ToastKind
  title: string
  detail?: string
}

interface ToastApi {
  show: (kind: ToastKind, title: string, detail?: string) => void
  success: (title: string, detail?: string) => void
  error: (title: string, detail?: string) => void
  warning: (title: string, detail?: string) => void
  info: (title: string, detail?: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const AUTO_DISMISS_MS = 4500

const STYLE: Record<ToastKind, { icon: typeof CheckCircle2; ring: string; iconCls: string }> = {
  success: { icon: CheckCircle2,   ring: "border-emerald-200", iconCls: "text-emerald-600" },
  error:   { icon: XCircle,        ring: "border-red-200",     iconCls: "text-red-600" },
  warning: { icon: AlertTriangle,  ring: "border-amber-200",   iconCls: "text-amber-600" },
  info:    { icon: Info,           ring: "border-gray-200",    iconCls: "text-gray-600" },
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [seq, setSeq] = useState(0)

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const show = useCallback((kind: ToastKind, title: string, detail?: string) => {
    setSeq((s) => {
      const id = s + 1
      setToasts((prev) => [...prev, { id, kind, title, detail }])
      return id
    })
  }, [])

  const api: ToastApi = {
    show,
    success: (t, d) => show("success", t, d),
    error:   (t, d) => show("error", t, d),
    warning: (t, d) => show("warning", t, d),
    info:    (t, d) => show("info", t, d),
  }

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex w-[min(92vw,360px)] flex-col gap-2">
        {toasts.map((t) => (
          <ToastCard key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const [entered, setEntered] = useState(false)
  const s = STYLE[toast.kind]
  const Icon = s.icon

  useEffect(() => {
    const raf = requestAnimationFrame(() => setEntered(true))
    const timer = setTimeout(onDismiss, AUTO_DISMISS_MS)
    return () => { cancelAnimationFrame(raf); clearTimeout(timer) }
  }, [onDismiss])

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border bg-white px-4 py-3 shadow-lg transition-all duration-300 ${s.ring} ${
        entered ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
      }`}
      style={{ boxShadow: "0 8px 24px rgba(16,24,40,0.12), 0 2px 6px rgba(16,24,40,0.08)" }}
      role="status"
    >
      <Icon className={`mt-0.5 h-5 w-5 flex-shrink-0 ${s.iconCls}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-gray-900">{toast.title}</p>
        {toast.detail && <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{toast.detail}</p>}
      </div>
      <button
        onClick={onDismiss}
        className="-mr-1 -mt-0.5 flex-shrink-0 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
        aria-label="Dismiss"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    // Fail-soft: outside a provider, log instead of throwing so a stray call
    // never crashes the dashboard.
    const noop = (kind: string, title: string, detail?: string) =>
      console.warn(`[toast:${kind}] ${title}${detail ? ` — ${detail}` : ""}`)
    return {
      show: (k, t, d) => noop(k, t, d),
      success: (t, d) => noop("success", t, d),
      error: (t, d) => noop("error", t, d),
      warning: (t, d) => noop("warning", t, d),
      info: (t, d) => noop("info", t, d),
    }
  }
  return ctx
}
