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

import { ProxyAgent } from "undici"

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
