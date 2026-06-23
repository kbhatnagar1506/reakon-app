// GST connector error model + the GSTN/GSP response classifier.
//
// THE LANDMINE this file exists for: GSTN/GSP business errors arrive INSIDE an
// HTTP 200 body, not as HTTP status codes. So every response is routed through
// classifyGstnEnvelope() before it is treated as success.
//
// Two design rules (from the adversarial review):
//   1. Do NOT blanket-map HTTP 401/403 -> auth_expired. GSP auth failures usually
//      come back inside 200 with a body code, and span several conditions with
//      different remedies. Only the expired-session sub-case may trigger re-OTP.
//   2. WhiteBooks' exact envelope field names are UNVERIFIED (their public docs are
//      wrong elsewhere). So the classifier tolerates variants and FAILS CLOSED:
//      no recognized success marker AND no recognized error -> treated as error,
//      never silently as success.

export type GstErrorKind =
  // transient — safe to retry with backoff
  | "network"
  | "rate_limited"
  | "server"
  // 2B generation lifecycle
  | "generating" // RET2B1023 — being generated, poll/retry later
  | "no_data" // RET2B1016 — benign empty result
  // auth — only auth_expired/auth_required may trigger re-OTP, and only rate-limited
  | "auth_expired"
  | "auth_required"
  // operator-actionable config problems — alert ops, NEVER re-prompt the taxpayer
  | "config_error" // bad client_id/secret, IP-not-allowlisted, ASP account inactive
  // request/contract problems
  | "bad_request"
  | "gsp_error"
  | "unknown"

export class GstError extends Error {
  readonly kind: GstErrorKind
  /** The provider's own error code, when present (e.g. RET2B1023, GSP021). */
  readonly code: string | null
  readonly httpStatus: number | null
  /** Raw payload/excerpt for debugging — callers must NOT log secrets from this. */
  readonly raw: unknown

  constructor(kind: GstErrorKind, message: string, opts?: { code?: string | null; httpStatus?: number | null; raw?: unknown }) {
    super(message)
    this.name = "GstError"
    this.kind = kind
    this.code = opts?.code ?? null
    this.httpStatus = opts?.httpStatus ?? null
    this.raw = opts?.raw
  }

  get isTransient(): boolean {
    return this.kind === "network" || this.kind === "rate_limited" || this.kind === "server" || this.kind === "generating"
  }

  /** True when the remedy is to refresh / re-OTP the taxpayer session. */
  get isAuth(): boolean {
    return this.kind === "auth_expired" || this.kind === "auth_required"
  }
}

// ── Provider error-code families ──────────────────────────────────────────────
// Sources: GSTN/GSP common error lists + WhiteBooks/e-invoice codes seen in the
// reference material. Treated as a best-effort map; unknown codes fail closed.

const EXPIRED_SESSION = new Set(["GSP022", "GSP023", "GSP053", "GSP054"]) // re-OTP
const CONFIG_ERRORS = new Set([
  "GSP018", "GSP020", "GSP014A", // bad/invalid client credentials
  "GSP021", // IP not whitelisted with GSP
  "GSP024", "GSP024A", "GSP034", // ASP account inactive/forbidden
  "1010", "1011", "1012", "1013", "1014", // e-invoice auth/credential family
])

// 2B lifecycle codes (arrive inside HTTP 200)
const GENERATING_CODES = new Set(["RET2B1023"])
// Benign "empty result" codes (arrive inside HTTP 200): RET11416 = IMS/GSTR
// "no records found"; RET13509 = GSTR-2A "no document found for the period".
const NO_DATA_CODES = new Set(["RET2B1016", "RETOTHER1003", "RET11416", "RET13509"])

/** Map an HTTP transport status to a kind. Deliberately does NOT special-case 401/403. */
export function classifyHttp(status: number): GstErrorKind {
  if (status === 429) return "rate_limited"
  if (status >= 500) return "server"
  if (status >= 400) return "bad_request"
  return "unknown"
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null
}

function firstString(...vals: unknown[]): string | null {
  for (const v of vals) {
    if (typeof v === "string" && v.trim()) return v.trim()
  }
  return null
}

// Keys that may carry secrets — redacted before a body is put into a log/message.
const SECRET_KEYS = new Set(["otp", "sek", "auth_token", "authtoken", "authToken", "token", "password", "client_secret", "txn"])

/** Compact, secret-redacted JSON excerpt of a GSP body, for surfacing the real cause. */
export function bodyExcerpt(body: unknown, max = 300): string {
  try {
    const redacted = JSON.parse(JSON.stringify(body, (k, v) => (SECRET_KEYS.has(k) ? "***" : v)))
    const s = typeof redacted === "string" ? redacted : JSON.stringify(redacted)
    return s.length > max ? s.slice(0, max) + "…" : s
  } catch {
    return ""
  }
}

/** Deep-clone a value with any secret-keyed field replaced by "***" (structure preserved). */
export function redactSecrets<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value, (k, v) => (SECRET_KEYS.has(k) ? "***" : v))) as T
  } catch {
    return value
  }
}

/** Map a provider error code to a kind. */
export function kindForCode(code: string | null): GstErrorKind {
  if (!code) return "gsp_error"
  const c = code.toUpperCase()
  if (GENERATING_CODES.has(code)) return "generating"
  if (NO_DATA_CODES.has(code)) return "no_data"
  if (EXPIRED_SESSION.has(c)) return "auth_expired"
  if (CONFIG_ERRORS.has(code) || CONFIG_ERRORS.has(c)) return "config_error"
  return "gsp_error"
}

export interface EnvelopeResult {
  ok: boolean
  /** The unwrapped success payload (best-effort) when ok. */
  data: unknown
  error: GstError | null
}

/**
 * Inspect a parsed JSON body returned with HTTP 200 and decide success/error.
 * Tolerant of field-name variants; FAILS CLOSED on anything unrecognized.
 *
 * Recognized success markers: status_cd "1" / status "1"|"success"|"ok",
 *   or a data/result/rek payload with no error object.
 * Recognized error shapes: top-level {error_cd|errorCode|code, message|error_msg|errorMsg},
 *   or nested under .error / .data / .data.error_report.
 */
export function classifyGstnEnvelope(body: unknown, httpStatus: number): EnvelopeResult {
  const root = asRecord(body)

  // Non-object 200 bodies are unexpected — fail closed.
  if (!root) {
    return {
      ok: false,
      data: null,
      error: new GstError("unknown", "Unrecognized (non-object) GSP response body", { httpStatus, raw: body }),
    }
  }

  // 0) Some GSPs (WhiteBooks among them) put the error as a STRING, not an object —
  //    e.g. {status_cd:"0", error:"Invalid GSTIN/Username"} or {error_msg:"..."}.
  //    BUT do NOT fire here when a structured error OBJECT is present (branch 1 owns
  //    that — it digs the nested error_cd, e.g. {error:{error_cd:"RET11416"}}). Otherwise
  //    a generic status_desc string would hijack the classification and lose the code.
  const hasErrObject = !!asRecord(root.error) || !!asRecord(asRecord(root.data)?.error)
  const stringErr = firstString(root.error, root.error_msg, root.errorMsg, root.message, root.status_desc, root.statusDesc)
  // Only treat a top-level string as an error when it isn't paired with a success flag.
  const topStatus = firstString(root.status_cd, root.status, root.statusCode)?.toLowerCase()
  if (stringErr && !hasErrObject && topStatus !== "1" && topStatus !== "success" && topStatus !== "ok") {
    const code = firstString(root.error_cd, root.errorCode, root.code)
    return {
      ok: false,
      data: null,
      error: new GstError(kindForCode(code), stringErr, { code, httpStatus, raw: body }),
    }
  }

  // 1) Find an error object in any of the known locations.
  const errLocations: unknown[] = [
    root.error,
    asRecord(root.data)?.error,
    asRecord(asRecord(root.data)?.error_report ?? null),
    // Some providers put the error fields at the top level.
    ("error_cd" in root || "errorCode" in root || "error_msg" in root) ? root : null,
  ]
  for (const loc of errLocations) {
    const er = asRecord(loc)
    if (!er) continue
    const code = firstString(er.error_cd, er.errorCode, er.code, er.err_cd)
    const msg = firstString(er.message, er.error_msg, er.errorMsg, er.msg, er.error_message)
    if (code || msg) {
      const kind = kindForCode(code)
      // no_data / generating are not hard failures — surface as typed errors callers branch on.
      return {
        ok: false,
        data: null,
        error: new GstError(kind, msg ?? `GSP error ${code ?? ""}`.trim(), { code, httpStatus, raw: body }),
      }
    }
  }

  // 2) Look for an explicit success marker.
  const statusFlag = firstString(root.status_cd, root.status, root.statusCode)
  const SUCCESS = new Set(["1", "success", "ok", "true"])
  if (statusFlag && SUCCESS.has(statusFlag.toLowerCase())) {
    return { ok: true, data: root.data ?? root.result ?? root.rek ?? root, error: null }
  }
  const FAILURE = new Set(["0", "fail", "failure", "error", "false"])
  if (statusFlag && FAILURE.has(statusFlag.toLowerCase())) {
    const excerpt = bodyExcerpt(body)
    return {
      ok: false,
      data: null,
      error: new GstError("gsp_error", `GSP reported failure${excerpt ? `: ${excerpt}` : " with no error detail"}`, { httpStatus, raw: body }),
    }
  }

  // 3) No status flag, no error object: accept ONLY if there's a recognizable data payload.
  if ("data" in root || "result" in root || "rek" in root) {
    return { ok: true, data: root.data ?? root.result ?? root.rek, error: null }
  }

  // 4) Fail closed — we cannot confirm success.
  const excerpt = bodyExcerpt(body)
  return {
    ok: false,
    data: null,
    error: new GstError("unknown", `Could not classify GSP response${excerpt ? `: ${excerpt}` : " (no success marker, no error)"}`, { httpStatus, raw: body }),
  }
}
