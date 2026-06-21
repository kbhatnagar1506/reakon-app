// Thin WhiteBooks REST client. GSP-agnostic mechanics:
//   - injects client creds + the `email` query param + per-call taxpayer headers
//   - routes egress through the static-IP proxy (per-request dispatcher, string URL)
//   - unwraps the GSTN "error-inside-200" envelope via classifyGstnEnvelope
//   - retries transient failures (GET only) with backoff
//
// No business logic and no WhiteBooks paths live here — those are in whitebooks.ts.

import type { Dispatcher } from "undici"
import { whitebooksDispatcher, resolveEgressIp } from "@/lib/gst/proxy"
import { GstError, classifyHttp, classifyGstnEnvelope, bodyExcerpt } from "@/lib/gst/errors"
import type { TaxpayerContext } from "@/lib/gst/types"

const TIMEOUT_MS = 20_000

export interface WbConfig {
  baseUrl: string
  clientId: string
  clientSecret: string
  email: string
  /** Registered static egress IP, sent as the `ip_address` header. */
  egressIp: string
}

export function loadConfig(): WbConfig {
  const baseUrl = process.env.WHITEBOOKS_BASE_URL
  const clientId = process.env.WHITEBOOKS_CLIENT_ID
  const clientSecret = process.env.WHITEBOOKS_CLIENT_SECRET
  const email = process.env.WHITEBOOKS_EMAIL
  const egressIp = process.env.GST_EGRESS_IP ?? ""
  const missing = [
    ["WHITEBOOKS_BASE_URL", baseUrl],
    ["WHITEBOOKS_CLIENT_ID", clientId],
    ["WHITEBOOKS_CLIENT_SECRET", clientSecret],
    ["WHITEBOOKS_EMAIL", email],
  ].filter(([, v]) => !v).map(([k]) => k)
  if (missing.length) {
    throw new GstError("config_error", `WhiteBooks config missing env: ${missing.join(", ")}`)
  }
  return { baseUrl: baseUrl!, clientId: clientId!, clientSecret: clientSecret!, email: email!, egressIp }
}

export interface WbRequestOpts {
  method: "GET" | "PUT" | "POST"
  path: string
  query?: Record<string, string | number | undefined | null>
  /** When present, injects gst_username/state_cd/txn/auth-token headers for a consented call. */
  ctx?: Partial<TaxpayerContext>
  /** Call-specific headers (e.g. `otp` on authtoken). WhiteBooks puts most params in headers. */
  extraHeaders?: Record<string, string>
  body?: unknown
  /** GET retries on transient errors. Default 3 for GET, 0 otherwise. */
  retries?: number
  /** Skip envelope classification and return the parsed JSON verbatim (bring-up/inspection). */
  rawEnvelope?: boolean
}

export interface WbResponse {
  /** Unwrapped success payload (or full body when rawEnvelope). */
  data: unknown
  /** Full parsed JSON body, always — kept for inspecting real shapes during bring-up. */
  raw: unknown
  httpStatus: number
}

function buildUrl(cfg: WbConfig, path: string, query?: WbRequestOpts["query"]): string {
  const url = new URL(path.replace(/^\//, ""), cfg.baseUrl.endsWith("/") ? cfg.baseUrl : cfg.baseUrl + "/")
  // `email` is required on nearly every WhiteBooks call.
  url.searchParams.set("email", cfg.email)
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v))
    }
  }
  return url.toString()
}

function buildHeaders(cfg: WbConfig, ctx?: Partial<TaxpayerContext>): Record<string, string> {
  const h: Record<string, string> = {
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    Accept: "application/json",
  }
  // ip_address is resolved per-request in wbRequest (async) and injected there;
  // a statically-configured cfg.egressIp still seeds it as a fast path.
  if (cfg.egressIp) h.ip_address = cfg.egressIp
  if (ctx?.gstUsername) h.gst_username = ctx.gstUsername
  if (ctx?.stateCd) h.state_cd = ctx.stateCd
  if (ctx?.txn) h.txn = ctx.txn
  // VERIFY during bring-up: exact header name WhiteBooks expects for the live session
  // token on data calls. `auth-token` is the working assumption; adjust once confirmed.
  if (ctx?.authToken) h["auth-token"] = ctx.authToken
  return h
}

/** Redacted one-line request summary for logs — never prints secrets/tokens. */
function logLine(method: string, path: string, ctx?: Partial<TaxpayerContext>): string {
  const who = ctx?.gstin ? ` gstin=${ctx.gstin}` : ""
  return `[gst/http] ${method} ${path}${who}`
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

export async function wbRequest(opts: WbRequestOpts): Promise<WbResponse> {
  const cfg = loadConfig()
  const url = buildUrl(cfg, opts.path, opts.query)
  const headers = buildHeaders(cfg, opts.ctx)
  // WhiteBooks/GSTN require a non-empty ip_address header declaring the source IP.
  // Prefer the end-user's IP when the caller threaded it (interactive auth calls);
  // otherwise fall back to the resolved static egress IP (background/data calls).
  const ipAddress = opts.ctx?.clientIp || (await resolveEgressIp())
  if (ipAddress) headers.ip_address = ipAddress
  if (opts.extraHeaders) Object.assign(headers, opts.extraHeaders)
  const maxRetries = opts.retries ?? (opts.method === "GET" ? 3 : 0)
  const dispatcher = whitebooksDispatcher()

  let body: string | undefined
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body)
    headers["Content-Type"] = "application/json"
  }

  let attempt = 0
  // eslint-disable-next-line no-constant-condition
  while (true) {
    attempt++
    let res: Response
    try {
      // MUST pass a string URL + init for the per-request dispatcher to survive
      // Next.js's patched fetch. Do NOT switch this to `new Request(...)`.
      res = await fetch(url, {
        method: opts.method,
        headers,
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        dispatcher,
      } as RequestInit & { dispatcher?: Dispatcher })
    } catch (e) {
      const err = new GstError("network", `WhiteBooks request failed: ${e instanceof Error ? e.message : String(e)}`, { raw: String(e) })
      if (attempt <= maxRetries) {
        await sleep(300 * 2 ** (attempt - 1))
        continue
      }
      console.error(`${logLine(opts.method, opts.path, opts.ctx)} -> network error`)
      throw err
    }

    const text = await res.text()
    let parsed: unknown = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      // Non-JSON body (HTML error page, gateway message, etc.)
      const kind = res.ok ? "unknown" : classifyHttp(res.status)
      const err = new GstError(kind, `Non-JSON response (HTTP ${res.status})`, { httpStatus: res.status, raw: text.slice(0, 500) })
      if (err.isTransient && attempt <= maxRetries) {
        await sleep(300 * 2 ** (attempt - 1))
        continue
      }
      console.error(`${logLine(opts.method, opts.path, opts.ctx)} -> non-JSON HTTP ${res.status}`)
      throw err
    }

    // Transport-level failure (but the body may still carry a typed GSP code).
    if (!res.ok) {
      const envelope = classifyGstnEnvelope(parsed, res.status)
      const err = envelope.error ?? new GstError(classifyHttp(res.status), `HTTP ${res.status}`, { httpStatus: res.status, raw: parsed })
      if (err.isTransient && attempt <= maxRetries) {
        await sleep(300 * 2 ** (attempt - 1))
        continue
      }
      console.error(`${logLine(opts.method, opts.path, opts.ctx)} -> HTTP ${res.status} kind=${err.kind} code=${err.code ?? "-"}`)
      throw err
    }

    // HTTP 200 — but errors can live inside the body.
    if (opts.rawEnvelope) {
      console.log(`${logLine(opts.method, opts.path, opts.ctx)} -> 200 (raw)`)
      return { data: parsed, raw: parsed, httpStatus: res.status }
    }

    const envelope = classifyGstnEnvelope(parsed, res.status)
    if (!envelope.ok) {
      const err = envelope.error!
      // `generating` (RET2B1023) is transient at the call level; the caller's poll
      // loop usually owns the retry, so we surface it rather than spin here.
      if ((err.kind === "network" || err.kind === "server" || err.kind === "rate_limited") && attempt <= maxRetries) {
        await sleep(300 * 2 ** (attempt - 1))
        continue
      }
      console.error(`${logLine(opts.method, opts.path, opts.ctx)} -> 200/body-error kind=${err.kind} code=${err.code ?? "-"} body=${bodyExcerpt(parsed)}`)
      throw err
    }

    console.log(`${logLine(opts.method, opts.path, opts.ctx)} -> 200 ok`)
    return { data: envelope.data, raw: parsed, httpStatus: res.status }
  }
}
