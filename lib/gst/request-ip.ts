// Extract the end-user's public IP from an inbound request.
//
// GSTN requires a non-empty `ip_address` header on auth calls declaring where the
// taxpayer's request originated. Behind Heroku's router the real client IP is the
// FIRST entry in X-Forwarded-For (the router appends downstream hops after it).

import type { NextRequest } from "next/server"

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/

export function clientIpFrom(req: NextRequest): string | undefined {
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
