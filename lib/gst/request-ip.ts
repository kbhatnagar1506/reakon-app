// Extract the end-user's public IP from an inbound request.
//
// GSTN requires a non-empty `ip_address` header on auth calls declaring where the
// taxpayer's request originated, and this same value keys the auth-route rate
// limiters (lib/ratelimit.ts) — so it must be tamper-proof, not just "usually right".
//
// Precedence:
//   1. CF-Connecting-IP — set by Cloudflare from the actual TCP connection at its
//      edge; a client CANNOT set or spoof this themselves (Cloudflare strips any
//      client-supplied copy before it reaches the origin). The only trustworthy
//      source once Cloudflare sits in front of Heroku. No-op today (header absent)
//      until Cloudflare is added — safe to ship ahead of that DNS change.
//   2. X-Forwarded-For, first entry — correct ONLY when Heroku's router is the sole
//      proxy in front of the dyno (true today, and stays true for anything that
//      bypasses Cloudflare, e.g. Heroku Scheduler hitting the *.herokuapp.com
//      domain directly). NOT tamper-proof on its own: a client can send its own
//      X-Forwarded-For, and depending on the proxy chain that value can land first.
//      Once Cloudflare is in front, prefer CF-Connecting-IP over this.
//   3. X-Real-IP — last-resort fallback some proxies set instead.

import type { NextRequest } from "next/server"

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/

export function clientIpFrom(req: NextRequest): string | undefined {
  const cf = req.headers.get("cf-connecting-ip")?.trim()
  if (cf && IPV4.test(cf)) return cf

  const xff = req.headers.get("x-forwarded-for")
  if (xff) {
    // First non-empty, well-formed IPv4 in the list is the originating client.
    for (const part of xff.split(",")) {
      const ip = part.trim()
      if (IPV4.test(ip)) return ip
    }
  }
  const real = req.headers.get("x-real-ip")?.trim()
  if (real && IPV4.test(real)) return real
  return undefined
}
