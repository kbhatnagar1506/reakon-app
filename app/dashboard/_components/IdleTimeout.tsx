"use client"

// Inactivity auto-logout. The server (lib/session.ts) is the real enforcer — it revokes
// any session idle past IDLE_TIMEOUT_MINUTES. This component is the UX layer on top:
//   • warns the user ~60s before the cutoff with a live countdown,
//   • logs them out cleanly the instant the window elapses (no waiting for a navigation),
//   • sends a throttled heartbeat while they're active so a long read/edit doesn't get
//     cut off server-side, and
//   • syncs activity across tabs via localStorage so working in one tab keeps all alive.
//
// Mounted only inside authenticated surfaces (dashboard / CA console / workspace) — never
// on the public demo.

import { useCallback, useEffect, useRef, useState } from "react"

const ACTIVITY_KEY = "reakon_last_activity"
const HEARTBEAT_MS = 5 * 60 * 1000 // bump the server at most this often while active
const TICK_MS = 1000               // how often we re-evaluate idle state
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "click"] as const

export default function IdleTimeout({ idleMinutes, warnSeconds = 60 }: { idleMinutes: number; warnSeconds?: number }) {
  const idleMs = idleMinutes * 60 * 1000
  const warnMs = warnSeconds * 1000

  // Seconds left in the warning window; null = no warning showing.
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const warningRef = useRef(false)          // mirror of "is the warning up" for event handlers
  const lastActivityRef = useRef(Date.now())
  const lastHeartbeatRef = useRef(Date.now())
  const loggingOutRef = useRef(false)

  const readActivity = useCallback(() => {
    // Honor the most recent activity from ANY tab (cross-tab keep-alive).
    let stored = 0
    try { stored = Number(localStorage.getItem(ACTIVITY_KEY)) || 0 } catch { /* private mode */ }
    return Math.max(lastActivityRef.current, stored)
  }, [])

  const doLogout = useCallback(async () => {
    if (loggingOutRef.current) return
    loggingOutRef.current = true
    try { await fetch("/api/auth/logout", { method: "POST", keepalive: true }) } catch { /* best effort */ }
    // Hard navigation — drops all in-memory app state and lands on the login screen with
    // the inactivity notice.
    window.location.href = "/?timeout=1"
  }, [])

  const markActivity = useCallback(() => {
    const now = Date.now()
    lastActivityRef.current = now
    try { localStorage.setItem(ACTIVITY_KEY, String(now)) } catch { /* private mode */ }
    // Throttled server heartbeat so the idle window slides while genuinely active.
    if (now - lastHeartbeatRef.current > HEARTBEAT_MS && document.visibilityState === "visible") {
      lastHeartbeatRef.current = now
      fetch("/api/auth/heartbeat", { method: "POST", keepalive: true })
        .then((r) => { if (r.status === 401) doLogout() }) // server already expired us
        .catch(() => { /* offline — the tick loop still enforces the cutoff */ })
    }
  }, [doLogout])

  const staySignedIn = useCallback(() => {
    warningRef.current = false
    setSecondsLeft(null)
    lastHeartbeatRef.current = 0 // force a fresh heartbeat now
    markActivity()
  }, [markActivity])

  useEffect(() => {
    // Passive activity resets the timer — EXCEPT while the warning is up, where we require
    // an explicit "Stay signed in" so an accidental mouse nudge can't silently keep a
    // walked-away session alive. (Real activity in another tab still auto-clears it.)
    const onActivity = () => { if (!warningRef.current) markActivity() }
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))

    const tick = setInterval(() => {
      if (loggingOutRef.current) return
      const idleFor = Date.now() - readActivity()
      if (idleFor >= idleMs) {
        doLogout()
      } else if (idleFor >= idleMs - warnMs) {
        warningRef.current = true
        setSecondsLeft(Math.max(0, Math.ceil((idleMs - idleFor) / 1000)))
      } else if (warningRef.current) {
        // activity from another tab pulled us back out of the warning window
        warningRef.current = false
        setSecondsLeft(null)
      }
    }, TICK_MS)

    markActivity() // seed

    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity))
      clearInterval(tick)
    }
  }, [idleMs, warnMs, readActivity, markActivity, doLogout])

  if (secondsLeft === null) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="idle-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <h2 id="idle-title" className="text-lg font-semibold text-gray-900">Still there?</h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">
          You&apos;ve been inactive for a while. For your security we&apos;ll sign you out in{" "}
          <span className="font-semibold tabular-nums text-gray-900">{secondsLeft}s</span>.
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
          <button
            onClick={staySignedIn}
            className="h-11 flex-1 rounded-lg bg-black text-sm font-medium text-white transition-opacity hover:opacity-90 cursor-pointer"
          >
            Stay signed in
          </button>
          <button
            onClick={doLogout}
            className="h-11 flex-1 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 cursor-pointer"
          >
            Log out now
          </button>
        </div>
      </div>
    </div>
  )
}
