"use client"

// Cloudflare Turnstile widget — explicit rendering (not the auto-inject div) so we
// hold the resulting token in React state and attach it to the auth request ourselves,
// rather than relying on a native form submit.
//
// The api.js loader is injected with a plain <script> element inside an effect, NOT
// next/script. next/script's afterInteractive/onReady injection proved unreliable here
// (the callback never fired, so window.turnstile never loaded and the widget never
// appeared — which, because the submit button is gated on having a token, would lock
// users out of login/signup entirely). A direct <script> with an onload promise is
// deterministic and independent of hydration timing.
//
// Renders NOTHING when NEXT_PUBLIC_TURNSTILE_SITE_KEY isn't set (mirrors the server-side
// verifyTurnstile() "not configured → feature off" behavior) — so an environment without
// the env var (a stray preview, a fork) never shows a broken widget or blocks a real send.

import { useEffect, useId, useRef } from "react"

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

type TurnstileInstance = {
  render: (
    container: string | HTMLElement,
    opts: { sitekey: string; callback: (token: string) => void; "error-callback"?: () => void; "expired-callback"?: () => void; theme?: "light" | "dark" | "auto" },
  ) => string
  remove: (widgetId: string) => void
  reset: (widgetId: string) => void
}
declare global {
  interface Window {
    turnstile?: TurnstileInstance
  }
}

// Load api.js exactly once per page; resolve when window.turnstile is ready. Shared
// across every Turnstile instance so switching login modes doesn't re-fetch the script.
let loaderPromise: Promise<void> | null = null
function loadTurnstile(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve()
  if (window.turnstile) return Promise.resolve()
  if (loaderPromise) return loaderPromise
  loaderPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile"]',
    )
    if (existing) {
      // Tag already in the DOM but window.turnstile not ready — poll briefly for it.
      const iv = setInterval(() => {
        if (window.turnstile) { clearInterval(iv); resolve() }
      }, 100)
      setTimeout(() => { clearInterval(iv); window.turnstile ? resolve() : reject(new Error("turnstile timeout")) }, 10000)
      return
    }
    const s = document.createElement("script")
    s.src = SCRIPT_SRC
    s.async = true
    s.defer = true
    s.onload = () => resolve()
    s.onerror = () => { loaderPromise = null; reject(new Error("turnstile script failed to load")) }
    document.head.appendChild(s)
  })
  return loaderPromise
}

// resetSignal: bump this number (from the parent) after a submit that consumed the
// token. A Turnstile token is single-use — once verifyTurnstile() calls siteverify,
// that token is spent, so a failed login/OTP retry must re-issue a fresh one. On each
// change we reset the widget, which clears the parent token and triggers a new render.
export default function Turnstile({ onToken, resetSignal = 0 }: { onToken: (token: string | null) => void; resetSignal?: number }) {
  const domId = `turnstile-${useId().replace(/:/g, "")}`
  const widgetIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!SITE_KEY) return
    let cancelled = false
    loadTurnstile()
      .then(() => {
        if (cancelled || !window.turnstile || widgetIdRef.current) return
        widgetIdRef.current = window.turnstile.render(`#${domId}`, {
          sitekey: SITE_KEY,
          callback: (token) => onToken(token),
          "error-callback": () => onToken(null),
          "expired-callback": () => onToken(null),
          theme: "light",
        })
      })
      .catch(() => { /* script blocked/failed — token stays null; nothing to render */ })
    return () => {
      cancelled = true
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current)
        widgetIdRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Re-issue a fresh token after the parent consumed the last one. Skip the initial
  // mount (resetSignal starts at 0) so we don't reset before a token was ever spent.
  const firstRun = useRef(true)
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return }
    if (widgetIdRef.current && window.turnstile) {
      onToken(null)
      window.turnstile.reset(widgetIdRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal])

  if (!SITE_KEY) return null
  return <div id={domId} />
}
