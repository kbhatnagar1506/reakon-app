// GST connector — normalized types and the GSP-swappable provider interface.
//
// Nothing in here is WhiteBooks-specific: callers depend only on these DTOs so a
// different GSP (e.g. Sandbox.co.in) can drop in behind the same interface. The
// WhiteBooks header/path drift lives entirely in lib/gst/whitebooks.ts.
//
// v1 NEAR-TERM SCOPE: connect → fetch → display. Reconciliation + IMS are deferred,
// so the IMS verbs are intentionally absent from this interface for now.

/** Per-taxpayer context threaded through every consented call. */
export interface TaxpayerContext {
  gstin: string
  gstUsername: string
  /** First 2 digits of the GSTIN. ALWAYS derived from gstin, never trusted from a caller. */
  stateCd: string
  /**
   * The session credential. Per WhiteBooks' own API demo, the `txn` generated at
   * otprequest and validated by authtoken is what's "valid for 6 hours" and is sent
   * on EVERY subsequent GST API call (and re-stamped by refreshtoken). So txn — not a
   * separate token — is the live session. This is the value we store (encrypted) and refresh.
   */
  txn?: string
  /** Optional separate auth token, if a given call/response surfaces one (sent as a header when present). */
  authToken?: string
  /** Session encryption key, if the GSP returns one. */
  sek?: string | null
  /**
   * End-user (taxpayer) public IP for this request. GSTN requires a non-empty
   * `ip_address` header declaring where the request originated; for interactive
   * auth calls that's the taxpayer's IP, captured from the inbound request.
   * Takes precedence over the resolved static egress IP.
   */
  clientIp?: string
}

export type GstinStatus =
  | "Active"
  | "Cancelled"
  | "Suspended"
  | "Provisional"
  | "Inactive"
  | "Unknown"

export interface TaxpayerSearchResult {
  gstin: string
  legalName: string | null
  tradeName: string | null
  status: GstinStatus
  stateCd: string | null
  registrationDate: string | null
  lastUpdated: string | null
  /** The raw provider payload, kept so we can inspect the real shape during bring-up. */
  raw: unknown
}

/** Result of /authentication/otprequest — the txn we must echo back with the OTP. */
export interface AuthRequestResult {
  txn: string
  raw: unknown
}

/** Result of /authentication/authtoken or /refreshtoken — a live session keyed on txn. */
export interface AuthSession {
  /** The session credential, valid ~6h, sent on every subsequent call and re-stamped on refresh. */
  txn: string
  /** Present only if the GSP returns a distinct auth token alongside the txn. */
  authToken?: string
  expiresAt: Date
  sek?: string | null
  raw: unknown
}

/** One page of a GSTR-2B pull (WhiteBooks paginates via filenum up to file count). */
export interface Gstr2bPage {
  rtnprd: string
  gendt: string | null
  chksum: string | null
  fileCount: number
  fileNum: number
  cpsumm: unknown
  docdata: unknown
  itcsumm: unknown
  raw: unknown
}

export interface Gen2bHandle {
  intTranId: string
  raw: unknown
}

export type Gen2bStatus = "generating" | "ready" | "no_data" | "error"

export interface Gstr2aSection {
  section: string
  retperiod: string
  rows: unknown[]
  raw: unknown
}

export interface Gstr1Section {
  section: string
  retperiod: string
  rows: unknown[]
  raw: unknown
}

export interface Gstr3bSummary {
  retperiod: string
  /** raw.data — the full GSTR-3B summary object as filed */
  data: unknown
  raw: unknown
}

export interface Gstr1Summary {
  retperiod: string
  /** raw.data — the GSTR-1 return summary (section-wise `sec_sum`, `gt`, …) as filed */
  data: unknown
  raw: unknown
}

/**
 * GSP-swappable connector surface. WhiteBooks is one implementation.
 * Public lookups need only client creds; everything else needs a live TaxpayerContext.
 */
export interface GstProvider {
  readonly name: "whitebooks" | "sandbox"

  // ── Public (no taxpayer consent) ──────────────────────────────
  searchGstin(gstin: string): Promise<TaxpayerSearchResult>

  // ── Taxpayer auth chain ───────────────────────────────────────
  requestOtp(ctx: Pick<TaxpayerContext, "gstin" | "gstUsername" | "stateCd" | "clientIp">): Promise<AuthRequestResult>
  exchangeOtp(
    ctx: Pick<TaxpayerContext, "gstin" | "gstUsername" | "stateCd" | "clientIp">,
    otp: string,
    txn: string,
  ): Promise<AuthSession>
  refreshToken(ctx: TaxpayerContext): Promise<AuthSession>
  logout(ctx: TaxpayerContext): Promise<void>

  // ── Returns reads (consented) ─────────────────────────────────
  fetch2B(ctx: TaxpayerContext, rtnprd: string, fileNum: number): Promise<Gstr2bPage>
  generate2B(ctx: TaxpayerContext, retPeriod: string): Promise<Gen2bHandle>
  poll2B(ctx: TaxpayerContext, intTranId: string): Promise<Gen2bStatus>
  fetch2A(ctx: TaxpayerContext, section: string, retperiod: string, opts?: { ctin?: string }): Promise<Gstr2aSection>
  fetch1(ctx: TaxpayerContext, section: string, retperiod: string, opts?: { ctin?: string }): Promise<Gstr1Section>
  fetch1Summary(ctx: TaxpayerContext, retperiod: string): Promise<Gstr1Summary>
  fetch3B(ctx: TaxpayerContext, retperiod: string): Promise<Gstr3bSummary>
}
