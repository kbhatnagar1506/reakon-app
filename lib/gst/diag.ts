// Bring-up diagnostics for the GST connector.
//
// checkEgressIp() is the MANDATORY smoke assertion from the build plan: it fetches
// an IP echo THROUGH the same proxy dispatcher the WhiteBooks client uses. On a
// deployed dyno with QUOTAGUARDSTATIC_URL set, the returned IP must be one of the
// registered QuotaGuard IPs — if it's the dyno's dynamic IP, the dispatcher was
// stripped and prod WhiteBooks calls will silently fail the allowlist.

import type { Dispatcher } from "undici"
import { whitebooksDispatcher, isProxied } from "@/lib/gst/proxy"
import { wbRequest } from "@/lib/gst/http"
import { redactSecrets } from "@/lib/gst/errors"
import type { TaxpayerContext } from "@/lib/gst/types"

// Read-only GST return paths we allow the raw diag to hit. Keeps the generic
// passthrough from ever touching a save/offset/file (mutating) endpoint.
const RAW_PATH_ALLOW = /^\/(gstr2b|gstr2a|gstr1|gstr3b|public)\//

export interface RawDump {
  path: string
  query: Record<string, string>
  httpStatus: number | null
  /** The verbatim parsed JSON body (rawEnvelope — never classified, never thrown on). */
  raw: unknown
}

/**
 * Bring-up shape capture: call a single GST READ endpoint and return the verbatim
 * body. Uses rawEnvelope so the GSTN "error-inside-200" envelope and any unexpected
 * shape come back untouched instead of being classified/thrown. GET-only, path
 * allowlisted — this never mutates returns.
 */
export async function rawGstCall(opts: {
  ctx?: Partial<TaxpayerContext>
  path: string
  query: Record<string, string>
}): Promise<RawDump> {
  if (!RAW_PATH_ALLOW.test(opts.path)) {
    throw new Error(`path not allowed for raw diag: ${opts.path}`)
  }
  const res = await wbRequest({
    method: "GET",
    path: opts.path,
    query: opts.query,
    ctx: opts.ctx,
    rawEnvelope: true,
    retries: 0,
  })
  // WhiteBooks echoes the request headers (incl. client_secret/txn) back in the
  // body — redact those before this leaves the server.
  return { path: opts.path, query: opts.query, httpStatus: res.httpStatus, raw: redactSecrets(res.raw) }
}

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
