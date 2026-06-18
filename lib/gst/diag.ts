// Bring-up diagnostics for the GST connector.
//
// checkEgressIp() is the MANDATORY smoke assertion from the build plan: it fetches
// an IP echo THROUGH the same proxy dispatcher the WhiteBooks client uses. On a
// deployed dyno with QUOTAGUARDSTATIC_URL set, the returned IP must be one of the
// registered QuotaGuard IPs — if it's the dyno's dynamic IP, the dispatcher was
// stripped and prod WhiteBooks calls will silently fail the allowlist.

import type { Dispatcher } from "undici"
import { whitebooksDispatcher, isProxied } from "@/lib/gst/proxy"

export interface EgressCheck {
  egressIp: string
  proxied: boolean
  /** The IP we registered as `ip_address`, for the caller to eyeball against egressIp. */
  configuredIp: string | null
  matchesConfigured: boolean | null
}

export async function checkEgressIp(): Promise<EgressCheck> {
  const dispatcher = whitebooksDispatcher()
  const res = await fetch("https://api.ipify.org?format=json", {
    signal: AbortSignal.timeout(10_000),
    dispatcher,
  } as RequestInit & { dispatcher?: Dispatcher })
  const body = (await res.json()) as { ip?: string }
  const egressIp = body.ip ?? "unknown"
  const configuredIp = process.env.GST_EGRESS_IP ?? null
  return {
    egressIp,
    proxied: isProxied(),
    configuredIp,
    matchesConfigured: configuredIp ? egressIp === configuredIp : null,
  }
}
