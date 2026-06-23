// WhiteBooks GSP provider. The ONLY file that hard-codes WhiteBooks paths and the
// param-key drift (rtnprd vs ret_period vs retperiod). Everything else is normalized.
//
// IMPORTANT (bring-up): the response field names below are the best-effort mapping
// from the reference doc and the GSTN contract, but WhiteBooks' exact envelope is
// UNVERIFIED. Every method keeps `raw` so the first real calls let us confirm shapes
// and correct the extractors. Parsing is defensive — unknown fields fall back to null,
// never throw.

import { wbRequest } from "@/lib/gst/http"
import { GstError } from "@/lib/gst/errors"
import type {
  GstProvider,
  TaxpayerContext,
  TaxpayerSearchResult,
  GstinStatus,
  AuthRequestResult,
  AuthSession,
  Gstr2bPage,
  Gen2bHandle,
  Gen2bStatus,
  Gstr2aSection,
  Gstr1Section,
  Gstr1Summary,
  Gstr3bSummary,
  ImsSection,
  ImsInvoiceList,
  ImsCount,
  ImsSaveRecord,
  ImsSaveHandle,
  ImsStatusResult,
  ImsSaveState,
} from "@/lib/gst/types"
import { IMS_SECTIONS } from "@/lib/gst/types"

const SIX_HOURS_MS = 6 * 60 * 60 * 1000

/** state_cd is ALWAYS the first 2 chars of the GSTIN — never trusted from a caller. */
export function deriveStateCd(gstin: string): string {
  return gstin.slice(0, 2)
}

function rec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null
}

/** Dig the first present value across candidate keys at the top level or one nesting in. */
function pick(body: unknown, ...keys: string[]): unknown {
  const root = rec(body)
  if (!root) return undefined
  const nests = [root, rec(root.data), rec(root.result), rec(root.header)].filter(Boolean) as Record<string, unknown>[]
  for (const obj of nests) {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null) return obj[k]
    }
  }
  return undefined
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : (typeof v === "number" ? String(v) : null)
}

function mapStatus(raw: string | null): GstinStatus {
  switch ((raw ?? "").toUpperCase()) {
    case "ACTIVE":
    case "ACT":
      return "Active"
    case "CANCELLED":
    case "CANCELED":
    case "CNL":
      return "Cancelled"
    case "SUSPENDED":
    case "SUS":
      return "Suspended"
    case "PROVISIONAL":
    case "PROV":
      return "Provisional"
    case "INACTIVE":
    case "INA":
      return "Inactive"
    default:
      return "Unknown"
  }
}

/**
 * Canonical IMS section key (= the lowercase /ims/save invdata key) → the UPPERCASE
 * token GSTN's /ims/invoices READ expects. Confirmed live (06AAJCV6335K1ZX): the read
 * tokens are B2B/B2BA/CN/CNA/DN/DNA/ECOM/ECOMA — lowercase keys and B2BCN/B2BDN/CDNR
 * are rejected with IMS0001 "Invalid Section". The save side keeps the lowercase keys.
 */
const IMS_READ_SECTION: Record<ImsSection, string> = {
  b2b: "B2B",
  b2ba: "B2BA",
  b2bcn: "CN",
  b2bcna: "CNA",
  b2bdn: "DN",
  b2bdna: "DNA",
  ecom: "ECOM",
  ecoma: "ECOMA",
}

export class WhiteBooksProvider implements GstProvider {
  readonly name = "whitebooks" as const

  // ── Public ────────────────────────────────────────────────────
  async searchGstin(gstin: string): Promise<TaxpayerSearchResult> {
    const { raw } = await wbRequest({ method: "GET", path: "/public/search", query: { gstin } })
    return {
      gstin: str(pick(raw, "gstin")) ?? gstin,
      legalName: str(pick(raw, "lgnm", "legalName", "legal_name", "nm")),
      tradeName: str(pick(raw, "tradeNam", "tradeName", "trade_name", "tradnm")),
      status: mapStatus(str(pick(raw, "sts", "status", "gstnStatus"))),
      // The search payload only carries jurisdiction names (stj/stjCd), not a 2-digit
      // state code — that IS the first two digits of the GSTIN.
      stateCd: deriveStateCd(gstin),
      registrationDate: str(pick(raw, "rgdt", "registrationDate", "regDate")),
      lastUpdated: str(pick(raw, "lstupdt", "lastUpdate", "lastUpdated")),
      raw,
    }
  }

  // ── Auth chain ────────────────────────────────────────────────
  async requestOtp(ctx: Pick<TaxpayerContext, "gstin" | "gstUsername" | "stateCd" | "clientIp">): Promise<AuthRequestResult> {
    const { raw } = await wbRequest({
      method: "GET",
      path: "/authentication/otprequest",
      query: { gstin: ctx.gstin },
      ctx: { gstUsername: ctx.gstUsername, stateCd: deriveStateCd(ctx.gstin), clientIp: ctx.clientIp },
    })
    const txn = str(pick(raw, "txn", "trans", "transaction_id", "txnId"))
    if (!txn) throw new GstError("gsp_error", "otprequest did not return a txn", { raw })
    return { txn, raw }
  }

  async exchangeOtp(
    ctx: Pick<TaxpayerContext, "gstin" | "gstUsername" | "stateCd" | "clientIp">,
    otp: string,
    txn: string,
  ): Promise<AuthSession> {
    // WhiteBooks authtoken: email + otp go in the QUERY (per the reference curl
    // `-G --data-urlencode 'otp=...'`); txn/username/state_cd/ip_address are headers.
    // Sending otp as a header yields an empty 200 body (GSP sees no OTP).
    const { raw } = await wbRequest({
      method: "GET",
      path: "/authentication/authtoken",
      query: { gstin: ctx.gstin, otp },
      ctx: { gstUsername: ctx.gstUsername, stateCd: deriveStateCd(ctx.gstin), txn, clientIp: ctx.clientIp },
    })
    return this.parseSession(raw, txn)
  }

  async refreshToken(ctx: TaxpayerContext): Promise<AuthSession> {
    // WhiteBooks/GSTN re-STAMP a new auth token keyed off the existing txn + live
    // session — there is no separate refresh-token string.
    const { raw } = await wbRequest({
      method: "GET",
      path: "/authentication/refreshtoken",
      query: { gstin: ctx.gstin, txn: ctx.txn },
      ctx,
    })
    return this.parseSession(raw, ctx.txn ?? "")
  }

  async logout(ctx: TaxpayerContext): Promise<void> {
    await wbRequest({
      method: "GET",
      path: "/authentication/logout",
      query: { gstin: ctx.gstin, txn: ctx.txn },
      ctx,
    })
  }

  private parseSession(raw: unknown, fallbackTxn: string): AuthSession {
    // The txn IS the session credential (valid ~6h, sent on every call, re-stamped on
    // refresh). A separate auth token is optional — keep it if present, don't require it.
    const txn = str(pick(raw, "txn", "trans", "transaction_id")) ?? fallbackTxn
    if (!txn) throw new GstError("gsp_error", "auth response did not yield a session txn", { raw })
    const authToken = str(pick(raw, "auth_token", "authtoken", "authToken", "token")) ?? undefined
    const sek = str(pick(raw, "sek", "session_key"))
    // Expiry is implied (~6h) rather than returned; default to 6h from now.
    const expSecs = pick(raw, "expiry", "expires_in", "exp")
    const expiresAt =
      typeof expSecs === "number"
        ? new Date(Date.now() + expSecs * 1000)
        : new Date(Date.now() + SIX_HOURS_MS)
    return { txn, authToken, sek, expiresAt, raw }
  }

  // ── Returns reads ─────────────────────────────────────────────
  async fetch2B(ctx: TaxpayerContext, rtnprd: string, fileNum: number): Promise<Gstr2bPage> {
    const { raw } = await wbRequest({
      method: "GET",
      path: "/gstr2b/all",
      query: { gstin: ctx.gstin, rtnprd, filenum: fileNum },
      ctx,
    })
    // Real shape (confirmed Jan+Dec 2026): raw.data.chksum, raw.data.data.{rtnprd,version,docdata,itcsumm,cpsumm}
    const outer = rec(raw)
    const outerData = rec(outer?.data)
    const inner = rec(outerData?.data) ?? outerData // graceful fallback if shape changes
    return {
      rtnprd: str(inner?.rtnprd) ?? rtnprd,
      gendt: str(inner?.gendt),
      chksum: str(outerData?.chksum ?? inner?.chksum),
      fileCount: Number(inner?.fc ?? inner?.fileCount ?? 1),
      fileNum,
      cpsumm: inner?.cpsumm ?? null,
      docdata: inner?.docdata ?? null,
      itcsumm: inner?.itcsumm ?? null,
      raw,
    }
  }

  async generate2B(ctx: TaxpayerContext, retPeriod: string): Promise<Gen2bHandle> {
    const { raw } = await wbRequest({
      method: "PUT",
      path: "/gstr2b/gen2b",
      query: { gstin: ctx.gstin, ret_period: retPeriod },
      ctx,
      body: { gstin: ctx.gstin, ret_period: retPeriod },
    })
    const intTranId = str(pick(raw, "int_tran_id", "intTranId", "reference_id", "ref_id"))
    if (!intTranId) throw new GstError("gsp_error", "gen2b did not return an internal txn id", { raw })
    return { intTranId, raw }
  }

  async poll2B(ctx: TaxpayerContext, intTranId: string): Promise<Gen2bStatus> {
    try {
      const { raw } = await wbRequest({
        method: "GET",
        path: "/gstr2b/get2b",
        query: { gstin: ctx.gstin, int_tran_id: intTranId },
        ctx,
      })
      const status = (str(pick(raw, "status", "status_cd")) ?? "").toLowerCase()
      if (["ready", "complete", "completed", "p", "1"].includes(status)) return "ready"
      return "generating"
    } catch (e) {
      if (e instanceof GstError) {
        if (e.kind === "generating") return "generating"
        if (e.kind === "no_data") return "no_data"
      }
      return "error"
    }
  }

  async fetch2A(ctx: TaxpayerContext, section: string, retperiod: string, opts?: { ctin?: string }): Promise<Gstr2aSection> {
    const { raw } = await wbRequest({
      method: "GET",
      path: `/gstr2a/${section}`,
      query: { gstin: ctx.gstin, retperiod, ctin: opts?.ctin },
      ctx,
    })
    const rows = pick(raw, section, "docdata", "data")
    return { section, retperiod, rows: Array.isArray(rows) ? rows : [], raw }
  }

  async fetch1(ctx: TaxpayerContext, section: string, retperiod: string, opts?: { ctin?: string }): Promise<Gstr1Section> {
    const { raw } = await wbRequest({
      method: "GET",
      path: `/gstr1/${section}`,
      query: { gstin: ctx.gstin, retperiod, ctin: opts?.ctin },
      ctx,
    })
    let rows: unknown[]
    if (section === "hsnsum") {
      // hsnsum response: raw.data.hsn.hsn_b2b — the key in data is "hsn", not "hsnsum"
      const hsn = rec(pick(raw, "hsn"))
      rows = (hsn?.hsn_b2b as unknown[]) ?? []
    } else {
      const found = pick(raw, section, "data")
      rows = Array.isArray(found) ? found : []
    }
    return { section, retperiod, rows, raw }
  }

  async fetch1Summary(ctx: TaxpayerContext, retperiod: string): Promise<Gstr1Summary> {
    const cfg = (await import("@/lib/gst/http")).loadConfig()
    const { raw } = await wbRequest({
      method: "GET",
      path: "/gstr1/retsum",
      // Same "retsum" family as 3B: pass the ASP dev email defensively (3B requires
      // it). Shape of the GSTR-1 summary is UNVERIFIED — kept in `raw` to confirm live.
      query: { gstin: ctx.gstin, retperiod, email: cfg.email },
      ctx,
    })
    // Expected (GSTN standard, single-level like the other GSTR-1 reads): raw.data is
    // the return summary object — `sec_sum[]` section totals + `gt`.
    return { retperiod, data: rec(raw)?.data ?? null, raw }
  }

  async fetch3B(ctx: TaxpayerContext, retperiod: string): Promise<Gstr3bSummary> {
    const cfg = (await import("@/lib/gst/http")).loadConfig()
    const { raw } = await wbRequest({
      method: "GET",
      path: "/gstr3b/retsum",
      // 3B uses "retperiod" (not "rtnprd") and requires the ASP developer email
      query: { gstin: ctx.gstin, retperiod, email: cfg.email },
      ctx,
    })
    // Real shape (confirmed Jan+Dec 2026): raw.data is the full 3B summary object
    return { retperiod, data: rec(raw)?.data ?? null, raw }
  }

  // ── IMS (Invoice Management System) ───────────────────────────
  // Shapes here are UNVERIFIED against production (IMS is provisioned but not yet
  // exercised). Every method keeps `raw`; parsing is defensive and never throws on
  // an unexpected field. On /ims reads gstin is a QUERY param; on /ims/save it's a
  // HEADER (with ret_period) — that param drift is hard-coded here, nowhere else.

  async fetchImsInvoices(ctx: TaxpayerContext, section: ImsSection, opts?: { status?: string }): Promise<ImsInvoiceList> {
    // GSTN's IMS read API wants UPPERCASE section TOKENS that differ from the save-
    // payload keys (confirmed live: B2B/B2BA/CN/CNA/DN/DNA/ECOM/ECOMA — NOT b2bcn etc.).
    const readToken = IMS_READ_SECTION[section] ?? section.toUpperCase()
    let raw: unknown
    try {
      const res = await wbRequest({
        method: "GET",
        path: "/ims/invoices",
        query: { gstin: ctx.gstin, section: readToken, status: opts?.status },
        ctx,
      })
      raw = res.raw
    } catch (e) {
      // RET11416 "No records found" = a valid but empty section, not a failure.
      if (e instanceof GstError && e.kind === "no_data") return { section, rows: [], raw: (e.raw as unknown) ?? null }
      throw e
    }
    // Confirmed envelope: raw.data.<lowercase-family> (e.g. data.b2b) holds the array.
    const data = rec(rec(raw)?.data) ?? rec(raw)
    let rows: unknown[] = []
    for (const key of [section, readToken.toLowerCase(), "invdata", "invoices", "inv"]) {
      const arr = data?.[key]
      if (Array.isArray(arr)) { rows = arr; break }
    }
    return { section, rows, raw }
  }

  async fetchImsCount(ctx: TaxpayerContext, opts?: { goodsType?: string }): Promise<ImsCount> {
    const { raw } = await wbRequest({
      method: "GET",
      path: "/ims/invoicescount",
      query: { gstin: ctx.gstin, goodsType: opts?.goodsType },
      ctx,
    })
    // Counts may arrive as { b2b: n, … } at top level or under data/counts.
    const counts: Partial<Record<ImsSection, number>> = {}
    const container = rec(pick(raw, "counts", "data")) ?? rec(raw)
    if (container) {
      for (const s of IMS_SECTIONS) {
        const v = container[s]
        const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
        if (Number.isFinite(n)) counts[s] = n
      }
    }
    return { counts, raw }
  }

  async saveImsActions(ctx: TaxpayerContext, retPeriod: string, records: ImsSaveRecord[]): Promise<ImsSaveHandle> {
    // Regroup the flat list into GSTN's per-section buckets.
    const invdata: Record<string, unknown[]> = {}
    for (const { section, record } of records) {
      ;(invdata[section] ??= []).push(record)
    }
    const { raw } = await wbRequest({
      method: "PUT",
      path: "/ims/save",
      // gstin + ret_period are HEADERS on save (not query); email is auto-added.
      extraHeaders: { gstin: ctx.gstin, ret_period: retPeriod },
      ctx,
      body: { rtin: ctx.gstin, reqtyp: "SAVE", invdata },
    })
    const intTranId = str(pick(raw, "int_tran_id", "intTranId", "reference_id", "ref_id"))
    if (!intTranId) throw new GstError("gsp_error", "ims/save did not return an internal txn id", { raw })
    return { intTranId, raw }
  }

  async pollImsStatus(ctx: TaxpayerContext, intTranId: string): Promise<ImsStatusResult> {
    const { raw } = await wbRequest({
      method: "GET",
      path: "/ims/status",
      query: { gstin: ctx.gstin, int_tran_id: intTranId },
      ctx,
    })
    const code = str(pick(raw, "status", "status_cd", "stcd"))
    const norm = (code ?? "").toUpperCase()
    // Mirror the gen2b poll convention ('p'/'1' => done). Explicit error markers => error;
    // anything else => still processing. Raw is logged upstream so we can correct codes.
    let state: ImsSaveState = "processing"
    if (["ER", "ERROR", "FAIL", "FAILED"].includes(norm)) state = "error"
    else if (["P", "C", "COMPLETE", "COMPLETED", "DONE", "1"].includes(norm)) state = "done"
    return { state, code, raw }
  }
}
