// Static-egress proxy for WhiteBooks calls ONLY.
//
// Heroku dynos egress from a rotating IP pool; WhiteBooks prod needs a stable,
// registered source IP. QuotaGuard Static provides one (env QUOTAGUARDSTATIC_URL,
// an http://user:pass@host:port URL). We attach this dispatcher PER REQUEST in
// lib/gst/http.ts — never via setGlobalDispatcher — so Supabase / Gemini / Twilio
// keep their direct, un-proxied egress.
//
// Wiring caveats proven on this exact stack (Next 15.5 / Node 24.8, undici 7.14.0):
//   - The per-request `dispatcher` only survives Next's patched fetch when called as
//     fetch(stringUrl, { dispatcher }). Passing a `new Request(...)` drops it.
//   - undici MUST match Node's bundled version (process.versions.undici = 7.14.0),
//     else fetch throws "invalid onRequestStart". We pin undici@7.14.0 in package.json.
//
// When QUOTAGUARDSTATIC_URL is unset (local/dev, or a future sandbox that doesn't
// enforce allowlisting) we return undefined and egress goes direct.

import { ProxyAgent, type Dispatcher } from "undici"

let cached: ProxyAgent | undefined
let cachedFor: string | undefined

export function whitebooksDispatcher(): ProxyAgent | undefined {
  const url = process.env.QUOTAGUARDSTATIC_URL
  if (!url) return undefined
  if (!cached || cachedFor !== url) {
    cached = new ProxyAgent({ uri: url })
    cachedFor = url
  }
  return cached
}

/** True when WhiteBooks egress is being routed through the static-IP proxy. */
export function isProxied(): boolean {
  return !!process.env.QUOTAGUARDSTATIC_URL
}

// WhiteBooks/GSTN require a non-empty `ip_address` header declaring the source IP
// of the request. Behind the QuotaGuard proxy that's the static egress IP — which
// we resolve once at runtime (through the proxy, so it reflects the real egress)
// and cache. GST_EGRESS_IP overrides this if an operator pins it explicitly.
let cachedEgressIp: string | undefined

export async function resolveEgressIp(): Promise<string> {
  const override = process.env.GST_EGRESS_IP
  if (override) return override
  if (cachedEgressIp !== undefined) return cachedEgressIp

  const dispatcher = whitebooksDispatcher()
  if (!dispatcher) {
    // Direct egress (local/dev): no stable IP to declare.
    cachedEgressIp = ""
    return cachedEgressIp
  }
  try {
    const res = await fetch("https://api.ipify.org?format=text", {
      signal: AbortSignal.timeout(8000),
      dispatcher,
    } as RequestInit & { dispatcher?: Dispatcher })
    const ip = (await res.text()).trim()
    cachedEgressIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) ? ip : ""
  } catch {
    cachedEgressIp = "" // leave empty rather than block; the call will surface the GSP error
  }
  return cachedEgressIp
}
