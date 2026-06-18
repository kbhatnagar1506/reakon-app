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
  /** Live GSTN auth token from the OTP exchange (how it is transmitted on data calls is VERIFY-pending). */
  authToken?: string
  /** Transaction id that ties the session together (received in the auth call). */
  txn?: string
  /** Session encryption key, if the GSP returns one. */
  sek?: string | null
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

/** Result of /authentication/authtoken or /refreshtoken — a live session. */
export interface AuthSession {
  authToken: string
  txn: string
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

/**
 * GSP-swappable connector surface. WhiteBooks is one implementation.
 * Public lookups need only client creds; everything else needs a live TaxpayerContext.
 */
export interface GstProvider {
  readonly name: "whitebooks" | "sandbox"

  // ── Public (no taxpayer consent) ──────────────────────────────
  searchGstin(gstin: string): Promise<TaxpayerSearchResult>

  // ── Taxpayer auth chain ───────────────────────────────────────
  requestOtp(ctx: Pick<TaxpayerContext, "gstin" | "gstUsername" | "stateCd">): Promise<AuthRequestResult>
  exchangeOtp(
    ctx: Pick<TaxpayerContext, "gstin" | "gstUsername" | "stateCd">,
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
}
