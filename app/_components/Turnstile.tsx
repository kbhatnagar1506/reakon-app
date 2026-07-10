"use client"

// Cloudflare Turnstile widget — explicit rendering (not the auto-inject div) so we
// can hold the resulting token in React state and attach it to the OTP-send request
// ourselves, rather than relying on a native form submit.
//
// Renders NOTHING when NEXT_PUBLIC_TURNSTILE_SITE_KEY isn't set (mirrors the
// server-side verifyTurnstile() "not configured → feature off" behavior) — so an
// environment without the env var (a stray preview, a fork) never shows a broken
// widget or blocks a real send.

import { useEffect, useId, useRef } from "react"
import Script from "next/script"

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

type TurnstileInstance = {
  render: (
    container: string | HTMLElement,
    opts: { sitekey: string; callback: (token: string) => void; "error-callback"?: () => void; "expired-callback"?: () => void; theme?: "light" | "dark" | "auto" },
  ) => string
  remove: (widgetId: string) => void
}
declare global {
  interface Window {
    turnstile?: TurnstileInstance
    __turnstileOnLoad?: () => void
  }
}

export default function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const domId = `turnstile-${useId().replace(/:/g, "")}`
  const widgetIdRef = useRef<string | null>(null)
  const scriptReadyRef = useRef(false)

  const renderWidget = () => {
    if (!SITE_KEY || !window.turnstile || widgetIdRef.current) return
    widgetIdRef.current = window.turnstile.render(`#${domId}`, {
      sitekey: SITE_KEY,
      callback: (token) => onToken(token),
      "error-callback": () => onToken(null),
      "expired-callback": () => onToken(null),
      theme: "light",
    })
  }

  useEffect(() => {
    if (window.turnstile) { scriptReadyRef.current = true; renderWidget() }
    return () => {
      if (widgetIdRef.current && window.turnstile) window.turnstile.remove(widgetIdRef.current)
      widgetIdRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!SITE_KEY) return null

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__turnstileOnLoad&render=explicit"
        strategy="afterInteractive"
        onReady={() => { window.__turnstileOnLoad = renderWidget; if (window.turnstile) renderWidget() }}
      />
      <div id={domId} />
    </>
  )
}
