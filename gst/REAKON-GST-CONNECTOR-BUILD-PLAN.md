# Reakon GST Connector — Single Source-of-Truth Build Plan (v1: reconcile + IMS, no filing)

> **DECISIONS LOCKED 2026-06-19:**
> 1. **§0.1 GSP identity → (A) WhiteBooks is canonical.** Ship a `v2.0` consent/privacy/terms naming WhiteBooks (verify exact registered legal entity + GST-portal GSP label), re-consent users, and have the connector refuse to connect any user whose linked consent predates the WhiteBooks notice. Replace all MasterGST/Tera-Software copy (`app/page.tsx:740`, `app/privacy`, `app/terms`, `schema.sql:368`).
> 2. **§0.2 Egress → QuotaGuard Static Micro ($19), NOT Enterprise/Mumbai.** Provision the cheap tier; send WhiteBooks the written IP/header questions; upgrade only if their answer forces it.
>
> **CONFIRMED FROM WHITEBOOKS' OWN ONBOARDING + API DEMO VIDEO 2026-06-19** (resolves several §2/§3 "VERIFY-pending" items):
> 1. **`ip_address` is AUDIT-ONLY, NOT an enforced allowlist** — WhiteBooks engineer, verbatim: *"you can enter any IP address, we are not going to block you or unblock you by the IP address — government is asking only for audit purpose"* (demo 6:22–6:33). ⇒ **QuotaGuard is NOT required.** Heroku dynos call WhiteBooks prod directly with any `ip_address` value. Do **not** provision the proxy; revisit only if a prod call ever returns `GSP021` (IP-not-whitelisted). The scaffold's `proxy.ts` already no-ops when `QUOTAGUARDSTATIC_URL` is unset — leave it unset. **§0.2 / Decision 2 is effectively void.**
> 2. **The `txn` IS the session credential** — generated at `/authentication/otprequest`, validated by `/authentication/authtoken` (+OTP), *"valid for 6 hours"*, sent on **every** subsequent GST API call, and re-stamped by `/authentication/refreshtoken` (demo 7:54, 10:12). There is no separate token to track. Store `txn` (encrypted), refresh between 5–6h via cron. (`refresh_token_enc` → `txn_enc` correction stands.)
> 3. **Portal GSP label = "BVM IT Consulting Services India Private Limited"** — the exact name to select on gst.gov.in → Manage API Access. Terms §5.3 placeholder now filled. (Onboarding: *"Please select GSP as BVM IT Consulting Services India Private Limited"*.)
> 4. **Sandbox IS available** — signup auto-creates sandbox client_id/secret; create a GSTN sandbox account (select GSP=BVM) to get a test GST username/number; sandbox OTP = `575757`. ⇒ **test the full search→auth→2B chain on sandbox**, no prod blast radius, no QuotaGuard. (`apisandbox.whitebooks.in`.)
> 5. **Confirmed details matching the scaffold:** `state_cd` = first 2 digits of GSTIN; `email` (Reakon's WhiteBooks-registered email) in QUERY, everything else in HEADERS; OTP passed as a header; prod OTP is delivered to the *taxpayer's* registered mobile/email (we relay via WhatsApp); `txn` mandatory on all GST calls.
> 6. **NEW VERIFY ITEM — client certificate / mTLS?** Onboarding offers downloads of "WhiteBooks SSL Certificate" + "GST Production/Sandbox Certificate (GSTN)". The demo's REST calls show only header-based auth (no client cert), so mTLS is *probably* not required for the REST wrapper (certs likely server-trust only), but CONFIRM before prod cutover.
>
> **SCOPE RE-CUT 2026-06-19 (user): RECONCILIATION IS DEFERRED.** Near-term goal = stand up the connector, **confirm the real data shapes (what WhiteBooks actually returns for /public/search, 2A, 2B and how the auth/session works), and DISPLAY that raw/parsed data read-only on the dashboard.** Only after we've seen real data and discussed do we build the reconciliation engine (matching, exception buckets, §16(4)/Rule-37 encoding, Message-3 ITC alerts, IMS). So **§7 (legal-rule engine), §8.1–8.6 (matching + IMS), and Message 3 are DEFERRED.** What stays in the near-term cut: Phase 0 (provision), Phase 1 (`/public/search`), Phase 2 (consent OTP chain), and a new **Phase 3-display** = fetch 2B/2A → store snapshot → show on dashboard (no matching). The `reconciliation_results`/`ims_actions` tables and recon code wait until the post-display discussion.

> **Status:** Synthesized from five design tracks + an adversarial verification pass. Where a design claim was **refuted or rated uncertain**, the verified guidance wins and is folded in inline. v1 scope = **reconciliation + IMS wedge, NO return filing.**
>
> **Build target:** WhiteBooks GSP (PROD creds purchased). Next.js 15.5 on Heroku app `reakon-auth`, Node 24.x / pnpm 10.x, Supabase (service-role, project `bzfmiumwpuelozrlhsvf`), Twilio WhatsApp, Gemini/Vertex. Purchase register = `document_extractions`. `users.gstin`/`users.legal_name` exist; `gst_username`/`state_cd` do not. Migrations are authored in-repo but **applied via the terminal Claude's Supabase MCP, never by hand.**

---

## 0. Two contradictions you must resolve before any code ships

These are the only things that can sink the whole effort. Both are **decisions for the user**, not engineering defaults.

### 0.1 GSP identity: legal docs say MasterGST, the connector targets WhiteBooks (BLOCKER)
Every user-facing legal surface names a **different GSP** than the one we're building against:
- `app/page.tsx:740` — consent checkbox: *"...through **MasterGST (Tera Software Limited)**, a licensed GSP..."*
- `app/privacy/page.tsx:67,115-138` — *"MasterGST (operated by Tera Software Limited) as our **exclusive** GSP"*
- `app/terms/page.tsx:75,128,136` — *"access your GST data **exclusively through MasterGST**"* and *"...select 'Tera Software' on the GST portal"*
- `supabase/schema.sql:368` — comment: *"GSTR-2A/2B via MasterGST (Tera Software)"*

MasterGST (Tera Software Ltd) and WhiteBooks (BVM IT Consulting Services India Pvt Ltd) are **legally distinct GSPs**. Under DPDP s.5/s.6, consent must be *specific* and *informed* and the notice must name the actual processor/recipient. **A v1.0 consent that names MasterGST does not legally cover routing taxpayer data through WhiteBooks**, and the portal-side instruction even tells users to authorise "Tera Software". The `gst_credentials.consent_id` FK is correct plumbing pointing at the *wrong* consent event.

**Decision required (pick one):**
- **(A) WhiteBooks is canonical** → ship a new `consent_version` (e.g. `v2.0`) whose notice/privacy/terms name **WhiteBooks (BVM IT Consulting Services India Pvt Ltd)**, re-consent all users, and have the connector **refuse to connect** when the linked consent predates the WhiteBooks notice. Update the stale `schema.sql:368` comment.
- **(B) MasterGST is canonical** → the legal docs are right and the WhiteBooks reference doc + `20260619` migration are an unreconciled planning artifact; re-point the connector at MasterGST. Existing v1.0 consents already cover it.

Either way, **existing v1.0 rows do not legally cover WhiteBooks.** Until decided, this is a hard gate on Phase 2 (the first consented call). All engineering below assumes **(A) WhiteBooks**; if (B), swap the provider adapter and skip the re-consent.

### 0.2 Networking/egress sizing rests on a refuted premise — do NOT default to QuotaGuard Enterprise Mumbai
The original networking track concluded "GSTN requires an Indian static IP → US QuotaGuard rejected → must buy QuotaGuard **Enterprise Mumbai ($219/mo)**." **Verification refuted this.** See §2. The default flips to **the cheapest stable-egress tier**, pending one written answer from WhiteBooks.

---

## 1. Architecture overview

```
WhatsApp (Twilio)                Heroku web dyno (Next.js 15, Node 24)            WhiteBooks GSP → GSTN
─────────────────                ─────────────────────────────────────            ─────────────────────
 inbound webhook  ─────────────▶  app/api/whatsapp/inbound/route.ts
   (receipts,                       ├─ runExtractionAsync (existing)
    OTP replies,                     │    └─ Message 2: searchGstin (Phase 1, no consent)
    IMS replies)                     ├─ pending_otp branch (Phase 2) ── exchangeOtp
                                     └─ answerQuestion router (lib/assistant.ts)
                                          └─ ims_action intent (Phase 4)
 outbound msgs   ◀─────────────  lib/whatsapp.ts (Twilio SDK → axios/https, NOT fetch)

 Heroku Scheduler ──────────────▶  app/api/cron/gst-refresh-tokens (every 10 min)
   (Bearer CRON_SECRET)              app/api/cron/gst-fetch-2b      (daily, day≥14 IST)

                          lib/gst/*  (server-only, GSP-swappable connector core)
                          proxy.ts → http.ts → whitebooks.ts → {crypto.ts, errors.ts, types.ts}
                          auth.ts (session lifecycle)  recon.ts  legal.ts  blocked.ts  ims.ts  gstr2b.ts
                                     │
                          all WhiteBooks egress ──▶ QuotaGuard proxy (static IP) ──▶ api.whitebooks.in
                          Supabase / Gemini / Twilio ──▶ direct egress (NOT proxied)
```

**Invariants (carried from existing conventions):**
- `export const runtime = "nodejs"` on every route/cron that touches `lib/gst/*` (Edge has no undici `ProxyAgent`).
- All DB access via service-role `createServerClient()` (RLS bypass; `auth.uid()` is null). RLS still ENABLED + FORCED as defense-in-depth.
- `node:crypto` only (mirrors `lib/session.ts`, `lib/argon2.ts`); never log secrets/tokens/OTPs.
- Connector is **server-only** — no `"use client"` file may import `lib/gst/*`.
- Migrations authored in `supabase/migrations/`, **applied via terminal-Claude Supabase MCP**.

---

## 2. Networking & static egress IP

### 2.1 What is actually true (corrected)
Two refuted/uncertain claims reshape this section:

- **REFUTED — "GSTN requires an Indian static IP for the GSP REST API."** The "max 4 Indian Static IPs" rule governs **NIC e-Invoice / e-Way-Bill DIRECT integration** and the **GSP's own backend MPLS link to GSTN** — *not* an ASP (Reakon) calling WhiteBooks' public REST wrapper. Reakon's egress IP is **never seen by GSTN**. GSTN sits behind GSTN-provisioned NAT/MPLS at the GSP↔GSTN boundary. Peer GSP ClearTax even serves prod from non-Indian AWS anycast IPs. **A Mumbai/AP-South-1 IP is not a GSTN requirement.**
- **UNCERTAIN — "QuotaGuard offers a dedicated AP-South-1 (Mumbai) IP on Enterprise."** QuotaGuard's own pages contradict each other on whether Mumbai is a live region, and dedicated IPs are "on request." Do **not** assume this is available or priced at the plain Enterprise rate.
- **UNCERTAIN — "the `ip_address` header must equal the egress IP / prod allowlists the header."** WhiteBooks docs describe `ip_address` as a **self-reported passthrough field** ("IP address of the system you are using"), not an enforced allowlist. The only allowlist Reakon faces is **WhiteBooks' OWN optional, Enterprise-tier ASP-facing IP allow-list** — which may not even be enabled on Reakon's plan. **Correct `REAKON-GST-CONNECTOR-REFERENCE.md §3.4**, which wrongly asserts prod "allowlists" the header.

**Net:** The static-egress dependency is still **justified** — Heroku dynos egress from a rotating pool, and GSPs *do* reject unregistered source IPs (error `GSP021` "IP Not White listed with GSP" exists on the returns channel). But the binding requirement is only *"a stable egress IP that WhiteBooks will allowlist if their optional IP allow-list is enabled."* **Any** stable IP satisfies that — US or Indian.

### 2.2 Decision (provisional, contingent on one WhiteBooks answer)
- **Default:** **QuotaGuard Static**, cheapest tier that yields a stable IP pair (Micro $19/mo for dev/low volume). Do **not** pre-commit to Enterprise/Mumbai.
- **Upgrade to a dedicated/single IP only if** WhiteBooks confirms (a) its IP allow-list is enabled on Reakon's plan AND (b) it validates the `ip_address` header strictly against the TCP source IP. In that case the two-IP failover (below) becomes a problem and you need a single pinned egress.
- **Keep fallbacks live** until the written answer lands: self-hosted NAT/proxy on a small VPS, or a GSP-side static-IP arrangement.

### 2.3 The two-IP failover reality (CONFIRMED — design gap in the reference doc)
QuotaGuard provisions a **PAIR** of static IPs (primary + secondary HA failover); *"traffic may route through either one at any time."* Consequences:
- **Allowlist BOTH IPs** with WhiteBooks (they accept up to 4, both fit).
- A single hard-pinned `ip_address` header **can contradict the live socket source IP** on a failover call. If WhiteBooks does strict header==source matching, that call fails. Mitigations: (i) prefer a single-egress/dedicated IP if strict matching is confirmed; or (ii) derive the actual egress IP at request time (periodic ipify-through-proxy) and send whichever IP the call left from; or (iii) if matching is **not** enforced, the header value is cosmetic and any registered IP is fine.

### 2.4 The `ip_address` header semantics — resolve empirically in Phase 0
Run the **header-mismatch experiment** against the consent-free `/public/search` with Reakon's **own** GSTIN (zero taxpayer blast radius) **in PROD** (sandbox does not enforce allowlisting, so it can't catch this):
1. Correct egress IP + correct header → expect success (baseline).
2. Correct egress IP + deliberately wrong header (`1.1.1.1`) → **succeeds ⇒ header value not enforced**; **fails ⇒ header is validated**.
3. (If feasible) correct header from a non-allowlisted egress → fails ⇒ source IP is what's enforced.

Until those run, label the rule **"assumed, pending verification,"** not "validated."

### 2.5 undici wiring — scoped to WhiteBooks only (CONFIRMED mechanism, with two caveats)
Node's global `fetch` does **not** auto-honor `QUOTAGUARDSTATIC_URL`/`HTTP_PROXY` (CONFIRMED). You must pass an undici `ProxyAgent` dispatcher explicitly. Verification **confirmed** that on this exact stack (Next 15.5.18 / Node 24.8.0) the **per-request `dispatcher` survives Next.js's patched fetch** for `fetch(stringUrl, { dispatcher })`. Two hard requirements make "reliably" hold:

1. **Always call `fetch(stringUrl, { ... dispatcher })`** — pass a **string URL** + init object. Do **NOT** pass a `new Request(...)` input: Next rebuilds Request objects from a fixed field allowlist that **drops** `dispatcher`.
2. **undici version must match Node's built-in.** The repo has **no** `undici` dependency today. Use Node 24's bundled `import { ProxyAgent } from "undici"` (or pin `undici` to the Node-bundled major). Mixing an arbitrary undici major throws `fetch failed - invalid onRequestStart`.

Selectivity (only WhiteBooks proxied; Supabase/Gemini direct; Twilio uses axios/https so it's unaffected — CONFIRMED) is achieved by attaching the dispatcher **per request** in the WhiteBooks client only — never `setGlobalDispatcher`.

```ts
// lib/gst/proxy.ts
import { ProxyAgent } from "undici"        // Node-24-bundled undici; do NOT add a mismatched undici

let cached: ProxyAgent | undefined
export function whitebooksDispatcher(): ProxyAgent | undefined {
  const url = process.env.QUOTAGUARDSTATIC_URL
  if (!url) return undefined               // dev/sandbox: direct egress
  if (!cached) cached = new ProxyAgent({ uri: url })  // QUOTAGUARDSTATIC_URL embeds basic auth
  return cached
}
```

```ts
// lib/gst/http.ts (excerpt — the ONLY place egress is proxied)
const res = await fetch(url.toString(), {        // ← STRING url, never new Request(...)
  method, headers, body,
  dispatcher: whitebooksDispatcher(),            // per-request; survives Next 15 patched fetch
  signal: AbortSignal.timeout(20_000),
} as RequestInit & { dispatcher?: import("undici").Dispatcher })
```

3. **Mandatory smoke assertion (not optional).** In Phase 0, call an IP-echo (`https://api.ipify.org`) **through the same `wbFetch`/dispatcher path** and assert the returned IP is one of the registered QuotaGuard IPs. If it's the dyno's dynamic IP, the dispatcher was stripped and prod will silently fail the allowlist. Local/sandbox cannot catch this — run it on a deployed dyno.

### 2.6 Provisioning order
1. `heroku addons:create quotaguardstatic:starter -a reakon-auth` (Micro $19; sets `QUOTAGUARDSTATIC_URL`, prints the IP **pair**).
2. Read both IPs: `heroku addons:open quotaguardstatic -a reakon-auth`.
3. **Register BOTH IPs** with WhiteBooks support; ask in writing: *(a) is your IP allow-list enabled on our plan? (b) do you validate the `ip_address` header against the TCP source IP, or is it audit-only? (c) how many IPs / what change-lead-time?* Budget lead time (e-invoice channel quotes 4–5 business days; the WhiteBooks returns-channel SLA is unconfirmed — confirm it).
4. Set env vars (§3.8). Keep `QUOTAGUARDSTATIC_URL` present in **prod only**, never in sandbox/dev (so sandbox stays on direct egress and burns no quota).
5. Phase-0 smoke: ipify-through-proxy assertion, then the §2.4 header experiment on `/public/search`.

---

## 3. Connector core (`lib/gst/*`)

Thin, GSP-swappable. Turns a typed method call into an authenticated, proxied HTTP call and returns a normalized DTO or a typed `GstError`. **No** business logic.

### 3.1 Module layout
| File | Owns |
|---|---|
| `lib/gst/types.ts` | `GstProvider` interface, normalized DTOs, `TaxpayerContext`, `GstEnv`. No runtime code. |
| `lib/gst/errors.ts` | `GstError` + `GstErrorKind`, the body-code classifier, `isTransient()`. The one place that knows "errors arrive inside HTTP 200." |
| `lib/gst/proxy.ts` | `ProxyAgent` factory keyed on `QUOTAGUARDSTATIC_URL` (§2.5). |
| `lib/gst/http.ts` | Thin REST client: header injection, `email` query param, GET/PUT, per-request proxy dispatch, envelope unwrap, timeout, retry/backoff. GSP-agnostic. |
| `lib/gst/whitebooks.ts` | `WhiteBooksProvider implements GstProvider`. The only file hard-coding WhiteBooks paths + param-key drift (`rtnprd`/`ret_period`). |
| `lib/gst/auth.ts` | Token/session lifecycle: OTP→authtoken→**re-stamp refresh**→logout, two-tier silent-refresh / WhatsApp re-OTP, reads/writes `gst_credentials`. |
| `lib/gst/crypto.ts` | AES-256-GCM encrypt/decrypt for tokens at rest (`node:crypto`), key-id prefix for rotation. |
| `lib/gst/blocked.ts` | Pure `classifyBlockedCredit(lineItems)` — extracted from `lib/assistant.ts` so recon + assistant share one 17(5) implementation. |
| `lib/gst/legal.ts` | §16(4) / Rule 37 date math (pure, IST). |
| `lib/gst/gstr2b.ts` | 2B fetch state machine (gen2b → get2b → /all pagination). |
| `lib/gst/recon.ts` | Matching engine + bucketing (pure, unit-testable). |
| `lib/gst/ims.ts` | IMS 6-verb client + save/poll loop. |
| `lib/gst/index.ts` | Composition root: `getProvider()` returns the configured singleton; re-exports public surface. |
| `lib/gst/sandbox.ts` *(later)* | `SandboxProvider` for Sandbox.co.in behind the same interface. |

Dependency arrows: `whitebooks.ts → http.ts → {crypto,errors,types}`. `auth.ts` sits above the provider. Callers only import from `index.ts`.

### 3.2 `GstProvider` interface (normalized — no WhiteBooks header/path strings leak to callers)
```ts
// lib/gst/types.ts
export interface TaxpayerContext {
  gstin: string; gstUsername: string;
  stateCd: string;          // ALWAYS derived inside provider as gstin.slice(0,2); never trusted from caller
  authToken?: string; txn?: string; sek?: string | null;
}
export interface AuthRequestResult { txn: string; }
export interface AuthSession { authToken: string; txn: string; expiresAt: Date; sek?: string | null; }
export interface TaxpayerSearchResult {
  gstin: string; legalName: string | null; tradeName: string | null;
  status: "Active"|"Cancelled"|"Suspended"|"Provisional"|"Unknown";
  stateCd: string | null; lastUpdated: string | null; raw: unknown;
}
export interface Gstr2bPage { rtnprd: string; gendt: string | null; chksum: string | null;
  fileCount: number; fileNum: number; cpsumm: unknown; docdata: unknown; itcsumm: unknown; raw: unknown; }
export interface Gen2bHandle { intTranId: string; }
export type Gen2bStatus = "generating"|"ready"|"no_data"|"error";
export interface Gstr2aSection { section: string; rows: unknown[]; raw: unknown; }
export interface Gstr1Section  { section: string; rows: unknown[]; raw: unknown; }

export interface GstProvider {
  readonly name: "whitebooks" | "sandbox";
  searchGstin(gstin: string): Promise<TaxpayerSearchResult>;                    // public, no consent
  requestOtp(ctx: Pick<TaxpayerContext,"gstin"|"gstUsername"|"stateCd">): Promise<AuthRequestResult>;
  exchangeOtp(ctx: Pick<TaxpayerContext,"gstin"|"gstUsername"|"stateCd">, otp: string, txn: string): Promise<AuthSession>;
  refreshToken(ctx: TaxpayerContext): Promise<AuthSession>;                     // re-STAMPS auth_token; see §3.5
  logout(ctx: TaxpayerContext): Promise<void>;
  fetch2B(ctx: TaxpayerContext, rtnprd: string, fileNum: number): Promise<Gstr2bPage>;
  generate2B(ctx: TaxpayerContext, retPeriod: string): Promise<Gen2bHandle>;
  poll2B(ctx: TaxpayerContext, intTranId: string): Promise<Gen2bStatus>;
  fetch2A(ctx: TaxpayerContext, section: string, retperiod: string, opts?: { ctin?: string }): Promise<Gstr2aSection>;
  fetch1 (ctx: TaxpayerContext, section: string, retperiod: string, opts?: { ctin?: string }): Promise<Gstr1Section>;
  // IMS (Phase 4) — 6 verbs, GSP-agnostic (§8)
  getImsInvoiceCount(ctx: TaxpayerContext, rtnprd: string): Promise<unknown>;
  getImsInvoices(ctx: TaxpayerContext, rtnprd: string, section: string, status?: string): Promise<unknown>;
  saveImsAction(ctx: TaxpayerContext, items: ImsSaveItem[]): Promise<{ referenceId: string }>;
  resetImsAction(ctx: TaxpayerContext, items: ImsResetItem[]): Promise<{ referenceId: string }>;
  getImsRequestStatus(ctx: TaxpayerContext, referenceId: string): Promise<unknown>;
  getImsFileDetails(ctx: TaxpayerContext, referenceId: string): Promise<unknown>;
}
```

### 3.3 Thin REST client (`lib/gst/http.ts`) — key points
- Injects the 6 headers + `email` query param; per-request proxy dispatcher (§2.5); timeout 20s; retry/backoff (default 3 for GET, 0 for non-idempotent PUT).
- `ip_address` header from a constant env (`GST_EGRESS_IP` / `WHITEBOOKS_SOURCE_IP`), **not** request-derived — but treat its enforcement as unverified (§2.4) and be ready to derive-at-runtime if WhiteBooks does strict matching.
- **The landmine:** business errors arrive inside HTTP 200. Every response goes through `classifyGstnEnvelope` before being treated as success.

### 3.4 Error handling (`lib/gst/errors.ts`) — corrected classifier

Two verified corrections reshape this:

**(a) REFUTED — "401/403 means token expired."** Do **NOT** map all 401/403 → `auth_expired`. GST/GSP auth failures usually arrive **inside HTTP 200** with a body code, and span ≥4 conditions with different remedies. Classify on the **body error code**, fail-closed, and only the expired-session sub-case triggers re-OTP:

| Failure class | Example codes | Remedy | Re-OTP? Retry? |
|---|---|---|---|
| Expired/invalid taxpayer session | GSP053/054/022/023, e-inv 1005 (expired sub-case) | refresh → re-OTP | re-OTP yes |
| Invalid client_id/secret | GSP020/018/014A, 1010/1011/1012 | alert Reakon ops (config) | no / no |
| IP not whitelisted | GSP021 | alert ops (proxy/allowlist) | no / no |
| ASP account inactive/forbidden | GSP024/024A/034, 1014 | alert ops (onboarding) | no / no |

Add a **per-user re-OTP rate limit / circuit breaker** so a misclassified credential/IP error can never spam the taxpayer with OTP prompts.

**(b) UNCERTAIN — exact WhiteBooks envelope field names.** RET2B1023/RET2B1016-inside-200 is **CONFIRMED**. The canonical GSTN shape (`status_cd "1"/"0"` + nested `error{error_cd,message}`) is confirmed for the *contract* but **not for WhiteBooks specifically** (their published docs are demonstrably wrong elsewhere). So `classifyGstnEnvelope` must **tolerate variants and fail-closed**:
- Top-level flag: accept `status_cd` **and** `status`.
- Error object: accept `message` **and** `error_msg`; error may sit top-level, under `.error`, under `.data`, or `.data.error_report` (Vayana-style).
- Handle the **encrypted-success** path (`status_cd "1"` with `data/rek/hmac`, no error).
- **Fail-closed:** if no recognized success indicator AND no recognized error field, classify `unknown`/error — never default to success.

```ts
// lib/gst/errors.ts (shape; tolerant + fail-closed)
export type GstErrorKind =
  | "network" | "rate_limited" | "server"        // transient
  | "generating"                                  // RET2B1023 -> poll/retry
  | "no_data"                                     // RET2B1016 -> benign empty
  | "auth_expired" | "auth_required"              // -> auth.ts (re-OTP), rate-limited
  | "config_error"                                // invalid client creds / IP-not-allowlisted -> alert ops, NO re-OTP
  | "bad_request" | "gsp_error" | "unknown";
// classifyHttp: 429->rate_limited, 5xx->server, 4xx->bad_request (do NOT blanket 401/403->auth_expired)
// classifyGstnEnvelope: RET2B1023->generating, RET2B1016->no_data,
//   GSP020/018/021/024 family + 1010-1014 -> config_error,
//   GSP022/023/053/054 + 1005(expired) -> auth_expired, else gsp_error; fail-closed to unknown.
```

### 3.5 Token & session lifecycle (`lib/gst/auth.ts`) — corrected refresh model

**REFUTED — "WhiteBooks issues a separate refresh_token."** WhiteBooks/GSTN do **not** issue a distinct refresh-token string. `/authentication/refreshtoken` is keyed off the **`txn` header** (+ still-valid session) and **re-stamps a NEW `auth_token` (+ new `sek`)** with a fresh ~6h expiry. Implications:
- `auth.ts` refresh sends the **`txn` header** and overwrites stored `auth_token` + `sek` + `expires_at` — it does **not** send/store a refresh-token.
- **Persist `txn`** (and `sek` if doing client-side session handling) per session; the `refresh_token_enc` column in the migration is **dead weight** → repurpose to store `txn`/`sek`, or drop it, before code lands.

**Two-tier policy:**
- **Tier 1 — silent refresh.** Cron `gst-refresh-tokens` (every 10 min) claims rows about to expire and re-stamps. Refresh **10–20 min early** to absorb a skipped Scheduler tick (6h token, 10-min ticks → huge margin).
- **Tier 2 — WhatsApp re-OTP.** When refresh finally fails with an *expired-session* code (only that class — §3.4), set `status='expired'`, fire `/otprequest`, prompt over WhatsApp. The 30-day silent window is **only reachable if the taxpayer set portal API-access duration to 30 days** (user-action, §6).

`ensureLiveSession(userId)` runs before every data read so the silent-refresh tier also self-heals lazily on demand.

### 3.6 Encryption at rest (`lib/gst/crypto.ts`) — CONFIRMED design
AES-256-GCM via `node:crypto`, **app-side** (not pgcrypto). 32-byte KEK from a new Heroku env var (`GST_TOKEN_ENC_KEY` / `GST_TOKEN_KEK`, base64). Per-value 12-byte random IV; GCM auth tag; 1-byte key-id prefix for rotation. Stored format `v1.<kid>.<iv_b64>.<tag_b64>.<ct_b64>` (or `bytea` `nonce(12)||ct||tag(16)` per the migration — pick one and be consistent; the migration uses `bytea`). Encrypt `auth_token`, `sek`/`txn`, `gst_username` (PII). Keep `gstin`/`state_cd` plaintext (indexing). Generate: `openssl rand -base64 32`. Never log the key or plaintext.

> **Naming reconciliation:** the connector track calls the KEK `GST_TOKEN_KEK`; the schema/rollout tracks call it `GST_TOKEN_ENC_KEY`. **Canonical = `GST_TOKEN_ENC_KEY`** (matches the authored migration's column comments). Use that one name everywhere.

### 3.7 Invocation surfaces (server-only)
- **Cron routes** (`gst-refresh-tokens`, `gst-fetch-2b`) — `runtime="nodejs"`, `Authorization: Bearer ${CRON_SECRET}` (same as `purge-data`).
- **WhatsApp inbound webhook** — mirrors the existing fire-and-forget `runExtractionAsync`: Message-2 `searchGstin` (Phase 1), `pending_otp` branch → `exchangeOtp` (Phase 2), `ims_action` router intent (Phase 4).
- Callers do `const gst = getProvider()` from `@/lib/gst`.

### 3.8 Env vars to add on `reakon-auth` (canonical names)
`GST_PROVIDER` (=`whitebooks`), `WHITEBOOKS_BASE_URL` (=`https://api.whitebooks.in` prod / `https://apisandbox.whitebooks.in` sandbox), `WHITEBOOKS_CLIENT_ID`, `WHITEBOOKS_CLIENT_SECRET`, `WHITEBOOKS_EMAIL` (Reakon's registered account email), `GST_EGRESS_IP` (the registered QuotaGuard IP used as `ip_address`), `QUOTAGUARDSTATIC_URL` (auto-set by add-on; **prod only**), `GST_TOKEN_ENC_KEY` (base64 32 bytes) + optional `GST_TOKEN_ENC_KEY_ID`. `CRON_SECRET` already exists. **`undici` need not be added** — use Node 24's bundled copy (§2.5).

---

## 4. Database schema

> One migration already authored: `supabase/migrations/20260619_gst_connector.sql` (gst_credentials, gstr2b_snapshots, reconciliation_results, ims_actions). A second recon/IMS-centric design (`20260620_reconciliation_ims.sql`) overlaps it. **Resolve to a single set of tables** (below) before applying. Apply via terminal-Claude Supabase MCP (project `bzfmiumwpuelozrlhsvf`). Verify `gen_random_uuid()` and `public.set_updated_at()` already exist (they do, per `schema.sql`).

All tables: `uuid` PK `default gen_random_uuid()`, `timestamptz created_at/updated_at` + shared `set_updated_at()` trigger, FK `public.users(id) ON DELETE CASCADE`, RLS **ENABLED + FORCED**, `revoke all from anon, authenticated`, enum guards (`do$$…duplicate_object`) for re-runnability.

### 4.1 Corrections baked into the schema
- **`users.gst_username`** column added (does not exist today). `state_cd` is **derived** (`left(gstin,2)`) — generated column or computed in app; no trusted input.
- **`refresh_token_enc` is dead weight** (no separate refresh token, §3.5) → **repurpose to `txn_enc`/`sek_enc` or drop.**
- **`ims_action_flag` enum is wrong** (§8): the authored migration has `enum ('A','R','P','D','no_action')`. **`'D'` (deemed) is NOT a recipient-settable action** — it's a system-computed status. **`no_action`/reset is a separate operation, not an action value.** Corrected enum: action = `('A','R','P')`; model `RESET` as its own request path; derive `DEEMED`/`NO_ACTION` as read-back status (from 2B `imsStatus`), never as a value you send.
- **Drop the IMS save `checksum`/`ims_hash` from the *2B doc*** as the save key. The IMS-actionable `hash` comes from the **separate IMS Get-Invoices** read, not the 2B pull (§8). Keep a checksum column only for your own recon idempotency, clearly separated.
- **2B versioning needs an explicit current-marker.** `UNIQUE(user_id,gstin,rtnprd,coalesce(chksum,''))` de-dupes but does not version safely; pair it with `is_current` (partial-unique) **and** order/key on `gendt`. **Verify in sandbox that WhiteBooks `/gstr2b/all` actually returns a content-mutating `chksum`** — if it omits it, `coalesce(chksum,'')` collapses every pull to one row and silently drops IMS recomputes; fall back to a server-computed hash of the normalized payload.
- **Consent linkage:** `gst_credentials.consent_id` FK to `public.consents` is correct plumbing but currently points at the **MasterGST** notice (§0.1). Gate connection on a consent whose version names WhiteBooks.

### 4.2 Tables (consolidated)

```sql
-- supabase/migrations/20260619_gst_connector.sql  (authored; apply via MCP after the §4.1 corrections)

-- users.gst_username (taxpayer's GST PORTAL username; header on every authed call)
alter table public.users add column if not exists gst_username text;

-- 1) gst_credentials — one row per user (v1: one GST connection per user)
create table if not exists public.gst_credentials (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.users(id) on delete cascade,
  gstin              text not null,
  gst_username_enc   text not null,                 -- AES-256-GCM (PII)
  state_cd           text not null,                 -- = left(gstin,2), enforced/derived
  status             text not null default 'none'
                       check (status in ('none','pending_otp','active','expired','reauth_needed','revoked')),
  auth_token_enc     bytea,                          -- AES-256-GCM (nonce||ct||tag)
  txn_enc            bytea,                          -- the session txn (re-stamp key); replaces refresh_token_enc
  sek_enc            bytea,                          -- session enc key if GSP returns one
  token_expires_at   timestamptz,
  session_started_at timestamptz,
  last_refresh_at    timestamptz,
  refresh_lock_at    timestamptz,                    -- atomic claim for the refresh sweep
  refresh_failures   int not null default 0,
  -- consent OTP relay state (§6)
  pending_otp        boolean not null default false,
  otp_txn            text,
  otp_requested_at   timestamptz,
  last_2b_attempt_at timestamptz,
  consent_id         uuid references public.consents(id) on delete set null,  -- must name WhiteBooks (§0.1)
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (user_id)
);
alter table public.gst_credentials enable row level security;
alter table public.gst_credentials force row level security;
create index if not exists idx_gst_cred_refresh   on public.gst_credentials (token_expires_at) where status='active';
create index if not exists idx_gst_cred_pending    on public.gst_credentials (status);
create index if not exists idx_gst_cred_pendingotp on public.gst_credentials (user_id) where pending_otp = true;
-- + set_updated_at trigger

-- 2) gstr2b_snapshots — versioned 2B pulls
create table if not exists public.gstr2b_snapshots (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users(id) on delete cascade,
  gstin         text not null,
  rtnprd        text not null,                       -- MMYYYY
  gendt         date,
  chksum        text,                                -- VERIFY WhiteBooks returns this; else server-hash
  version       int not null default 1,
  file_count    int,
  raw_payload   jsonb not null,                       -- merged filenum pages
  total_taxable numeric(15,2), total_cgst numeric(15,2), total_sgst numeric(15,2),
  total_igst numeric(15,2), total_cess numeric(15,2),
  itc_available numeric(15,2), itc_unavailable numeric(15,2),
  status        text not null default 'pending'
                  check (status in ('pending','generating','ready','no_data','error')),
  int_tran_id   text,
  api_error_code text,                                -- RET2B1023 / RET2B1016 first-class
  is_current    boolean not null default true,
  fetched_at    timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.gstr2b_snapshots enable row level security;
alter table public.gstr2b_snapshots force row level security;
create unique index if not exists uq_2b_chksum   on public.gstr2b_snapshots (user_id,gstin,rtnprd,coalesce(chksum,''));
create unique index if not exists uq_2b_current  on public.gstr2b_snapshots (user_id,gstin,rtnprd) where is_current;
create index if not exists idx_2b_poll on public.gstr2b_snapshots (status) where status in ('pending','generating');

-- 2b) per-doc 2B rows (immutable supplier truth, drives matching)
create table if not exists public.gstr2b_documents (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,
  snapshot_id  uuid references public.gstr2b_snapshots(id) on delete cascade,
  gstin        text not null, rtnprd text not null, gendt date,
  section      text not null,                          -- b2b|b2ba|cdnr|cdnra|impg|impgsez
  ctin text, trdnm text, supprd text, supfildt date,   -- supfildt null => missing-in-2b signal
  inum text, inum_norm text, idt date, doc_typ text,
  val numeric(15,2), txval numeric(15,2),
  igst numeric(15,2) default 0, cgst numeric(15,2) default 0,
  sgst numeric(15,2) default 0, cess numeric(15,2) default 0,
  pos text, itcavl text, itc_rsn text, rev text,
  ims_status text,                                      -- imsStatus per invoice (read from 2B; A/R/P/no-action/DEEMED)
  irn text, srctyp text,
  raw jsonb not null, fetched_at timestamptz not null default now(),
  unique (user_id, rtnprd, section, ctin, inum_norm, idt)
);
alter table public.gstr2b_documents enable row level security;
alter table public.gstr2b_documents force row level security;

-- 3) reconciliation_results — derived, recomputable per run
create table if not exists public.reconciliation_results (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  rtnprd          text not null,
  snapshot_id     uuid references public.gstr2b_snapshots(id) on delete cascade,
  extraction_id   uuid references public.document_extractions(id) on delete set null,
  gstr2b_doc_id   uuid references public.gstr2b_documents(id) on delete set null,
  bucket          text not null check (bucket in (
                    'matched','probable','missing_in_2b','missing_in_books',
                    'value_mismatch','gstin_mismatch','date_variance',
                    'duplicate','blocked_credit','rcm')),
  match_score     numeric(4,3),
  itc_tag         text check (itc_tag in ('eligible','ineligible','hold')),
  itc_at_risk     numeric(15,2),
  section_16_4_deadline date,                          -- = min(30-Nov-next-FY, GSTR-9 filing date) — see §7
  days_to_16_4    int, at_risk boolean default false, at_risk_reason text,
  rule37_due_date date,
  variance        jsonb,
  notified_at     timestamptz,                          -- Message-3 dedupe
  created_at      timestamptz not null default now(),
  unique (user_id, rtnprd, extraction_id, gstr2b_doc_id)
);
alter table public.reconciliation_results enable row level security;
alter table public.reconciliation_results force row level security;
create index if not exists idx_recon_bucket   on public.reconciliation_results (user_id,bucket);
create index if not exists idx_recon_16_4      on public.reconciliation_results (user_id,section_16_4_deadline) where at_risk;
create index if not exists idx_recon_notify    on public.reconciliation_results (user_id) where notified_at is null;

-- 4) ims_actions — APPEND-ONLY action ledger (no updated_at/trigger)
create table if not exists public.ims_actions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  gstr2b_doc_id   uuid references public.gstr2b_documents(id) on delete cascade,
  recon_result_id uuid references public.reconciliation_results(id) on delete set null,
  gstin text not null, rtnprd text not null,
  ims_hash        text not null,                        -- from IMS Get-Invoices, NOT the 2B pull (§8)
  inv_ref         text,
  prompted_at     timestamptz, whatsapp_msg_id uuid references public.whatsapp_messages(id) on delete set null,
  decided_flag    text check (decided_flag in ('A','R','P')),   -- corrected: A/R/P only
  decided_at      timestamptz,
  decided_via     text,                                 -- 'whatsapp_semantic'|'auto'|'dashboard'
  remarks         text, source text default 'whatsapp',
  post_status     text default 'pending' check (post_status in ('pending','queued','posted','failed','reset')),
  post_ref_id     text, api_response jsonb, error_message text,
  acted_at        timestamptz, posted_at timestamptz,
  created_at      timestamptz not null default now()
);
alter table public.ims_actions enable row level security;
alter table public.ims_actions force row level security;
create index if not exists idx_ims_lookup on public.ims_actions (user_id,gstin,rtnprd,acted_at desc);
create index if not exists idx_ims_retry  on public.ims_actions (user_id,rtnprd,post_status) where post_status in ('pending','queued');
```

### 4.3 Re-pull & versioning
2B is static **within** a period but `gendt`/`chksum` change on late supplier filings (which actually land in a *later* month's 2B, separated by `rtnprd`) and on **IMS recompute / forced regeneration** before GSTR-3B (which mutates the *same* `rtnprd` — routine since IMS is mandatory). Identical re-pull collapses via the unique key; a new `chksum`/`gendt` inserts a new version and flips `is_current`. `reconciliation_results.snapshot_id` pins each verdict to the snapshot it ran against; re-recon writes a fresh verdict set without touching `ims_actions`.

### 4.4 Account-deletion cascade (DPDP) + open audit-retention decision
`users` delete CASCADEs `gst_credentials`, `gstr2b_snapshots` (→ `gstr2b_documents` → `reconciliation_results`), and `ims_actions`. **OPEN DECISION:** a strict GST audit-retention requirement may need `ims_actions` **exempt** from the user-erasure cascade — currently they're deleted with the user. Decide before go-live.

---

## 5. Background jobs

**Decision: stay on "Heroku Scheduler → self-fetch `/api/cron/*` POST with `CRON_SECRET`." No worker dyno yet.** It's the proven pattern (`purge` script + `purge-data` route; `Procfile` has only `web: pnpm start`). Promote to a `worker:` process only if a refresh sweep can't finish in 10 min or you need sub-10-min granularity.

**Scheduler limits to design around (CONFIRMED):** finest granularity **10 min**; **no execution guarantee** — jobs may be **skipped, run late, OR run twice**; a Scheduler dyno is **killed at its scheduling interval**. So: every job must be **idempotent, resumable, and safe to run twice**, and must **return fast / chunk work**.

Add npm scripts mirroring `purge`:
```jsonc
"gst:refresh-tokens": "node -e \"fetch(process.env.APP_URL+'/api/cron/gst-refresh-tokens',{method:'POST',headers:{Authorization:'Bearer '+process.env.CRON_SECRET}}).then(r=>r.json()).then(d=>{console.log(JSON.stringify(d));if(!d.ok)process.exit(1)}).catch(e=>{console.error(e);process.exit(1)})\"",
"gst:fetch-2b":       "node -e \"fetch(process.env.APP_URL+'/api/cron/gst-fetch-2b',{method:'POST',headers:{Authorization:'Bearer '+process.env.CRON_SECRET}}).then(r=>r.json()).then(d=>{console.log(JSON.stringify(d));if(!d.ok)process.exit(1)}).catch(e=>{console.error(e);process.exit(1)})\""
```
Scheduler: `pnpm gst:refresh-tokens` **every 10 min**; `pnpm gst:fetch-2b` **daily** (Scheduler runs UTC — compute IST in code or set dyno TZ; honor the day≥14 IST gate).

### 5.1 `gst-refresh-tokens` (every 10 min)
Atomic DB claim (dynos are ephemeral, can't hold a mutex):
```sql
update public.gst_credentials
   set refresh_lock_at = now()
 where status = 'active'
   and token_expires_at < now() + interval '20 minutes'                 -- refresh ~10-20 min early
   and (refresh_lock_at is null or refresh_lock_at < now() - interval '5 minutes')  -- stale-lock reclaim
 returning *;                                                            -- UPDATE...RETURNING = overlap guard
```
For each row: `refreshToken` (sends `txn` header; re-stamps `auth_token`+`sek`+expiry). On success: re-encrypt, `token_expires_at = now()+6h`, clear lock, reset failures. On **expired-session** failure only (§3.4): `status='expired'`, enqueue WhatsApp re-OTP. Safe to run twice (the claim + idempotent write tolerate it).

### 5.2 `gst-fetch-2b` (daily, day≥14 IST)
```
if IST_day_of_month < 14: return {skipped:'2B not generated yet'}     // legal gate §7
period = previous-month MMYYYY
rows = gst_credentials where status='active' and gstin not null
       and not exists (ready/reconciled gstr2b_snapshots for (user,period))   // idempotency
       order by last_2b_attempt_at nulls first  limit 25                       // chunk
for each: ensure fresh token; gen2b -> poll get2b;
  RET2B1023 -> record last_2b_attempt_at, MOVE ON (next daily tick retries; do NOT busy-wait);
  ready -> GET /gstr2b/all paginate filenum..fc -> upsert snapshot+documents;
  run reconciliation -> reconciliation_results;  push Message 3 (§9).
```
A skipped day just lands recon a day later; the daily cadence self-heals toward "everyone reconciled." `limit 25` keeps each run well under the interval ceiling.

---

## 6. WhatsApp consent / OTP UX

### 6.1 GSTIN + gst_username collection (new surface)
Registration stays email/password-only (no phone/GSTIN there). **Decision: a one-time "Connect your GST" step on a new `app/dashboard/onboarding` page** (none exists today — `app/dashboard/` has only `documents/`), shown after first login when `users.gstin IS NULL`.
1. Form: GSTIN (format-checked client+server against existing `users_gstin_format_chk`) + GST-portal username.
2. On blur, call Phase-1 `/public/search` → confirm **Active** + auto-fill `legal_name`.
3. Save → `users.gstin`, `users.gst_username`; create `gst_credentials` (`status='none'`/`pending`).
4. **Show the portal 30-day instruction (CONFIRMED user-action):** *"One-time portal step so we don't ask for an OTP every 6 hours: GST portal → My Profile → Manage API Access → Enable → choose 30 days → Confirm."* GSTN range is 6h–30d, **taxpayer-set, not GSP-set**; without it the silent session degrades to 6-hourly re-OTP.
5. Trigger the consent OTP flow over WhatsApp.
6. Gate WhatsApp ITC features on `phone_verified && gst_credentials.status='active'`.

### 6.2 OTP disambiguation — DB state flag, not the LLM router (CONFIRMED)
A GST OTP is a bare 6-digit number with zero linguistic signal; the Gemini router cannot distinguish `"575757"` (OTP) from `"how much was invoice 575757"`. **GSTN generates the OTP and sends it to the taxpayer directly — Reakon never sees it in advance, never hashes/verifies it; it only relays the reply to `/authentication/authtoken`.** Use a **scoped, expiring `pending_otp` state** (set when Reakon sends the prompt, cleared on consume/timeout, mirroring the 10-min OTP TTL) as the disambiguator — a stale bare boolean must not swallow a legitimate data question.

Inbound webhook branch **before** `answerQuestion`:
```ts
if (numMedia === 0 && msgBody?.trim()) {
  const otp = msgBody.trim()
  const pending = await getPendingOtpCredential(user.id)   // pending_otp=true AND otp_requested_at > now()-10min
  if (pending && /^\d{4,8}$/.test(otp)) { await completeGstAuth(user.id, otp); return TWIML_OK }
  // else fall through to answerQuestion (with a 'gst_otp_pending' context hint so the fallback won't hallucinate)
}
```
State gates it; shape (`/^\d{4,8}$/`) refines it; the assistant is the graceful fallback. **Never hash or log the GST OTP** (mirror `sendOtpTemplate` redaction). Do **not** reuse `lib/otp.ts` (that's Reakon's own login OTP).

### 6.3 Message sequence
1. Trigger `/authentication/otprequest` (headers: client creds, `gst_username`, `state_cd`, `ip_address`, new `txn`; query `email`) → GSTN sends OTP to the **taxpayer**. Set `pending_otp=true, otp_txn=TXN, otp_requested_at=now()`. WhatsApp: *"🔐 The GST portal just sent a 6-digit OTP to your registered mobile/email. Reply with it to finish. (Reakon never sees your GST password.)"*
2. User replies → `pending_otp` branch → `/authentication/authtoken` (`txn=otp_txn`, `otp`). Store encrypted `auth_token`+`txn`+`sek`, `expires_at=now()+6h`, `status='active'`, clear pending. WhatsApp: *"✅ GST account connected."*
3. Silent refresh keeps it alive (§5.1) up to the portal duration.
4. Re-OTP on expiry: same branch closes the loop. Sandbox OTP is fixed `575757`, so steps 1–2 are fully testable without a real GSTN OTP.

---

## 7. Legal-rule encoding (IST, date-only math)

### 7.1 Section 16(4) deadline — CORRECTED (not a fixed 30-Nov from invoice_date)
**REFUTED — "deadline is fixed at 30 Nov of next FY, computed purely from invoice_date."** The statutory limit is the **earlier of (30 Nov of following FY) OR (actual GSTR-9 filing date)**. An early GSTR-9 filer closes the window before 30 Nov. Compute:
```
deadline = min( date(fy_end_year, 11, 30),  gstr9_filing_date_for_FY )   // gstr9 via /public/rettrack
```
- `fy_end_year = invoice.month >= 4 ? invoice.year+1 : invoice.year`.
- Examples: idt 2025-07-15 → FY25-26 → 30-Nov-2026 (clamped by GSTR-9 if filed earlier); idt 2026-04-05 → FY26-27 → 30-Nov-2027.
- The schema's plain `section_16_4_deadline date` column is **adequate** (CONFIRMED) because recon **re-runs per snapshot** and re-derives the clamp each time — *provided the recon logic actually consults `/public/rettrack` for the GSTR-9 date* and uses the `min`. Hardcoding 30-Nov would fire `at_risk` too late for early filers.
- **Statutory overrides (out of v1 default-case, surface with a disclaimer):** s.16(5) reopened FY17-18..20-21 (fixed 30-Nov-2021 cutoff, now historic); s.16(6) for revoked-then-restored registrations (timelines keyed to cancellation/revocation, not invoice date).
- Countdown tiers for WhatsApp urgency: `≤0` lost (still shown), `≤30` 🔴, `≤90` 🟠, else 🟢. **Present the countdown as indicative / "CA-verify," not authoritative advice.**

### 7.2 Rule 37 — 180-day payment reversal (surfaced, not enforced)
`rule37_due_date = invoice_date + 180 days`. No bank/AP feed, so **surface only**: when `today > due_date − 15` on a matched/claimed invoice, WhatsApp *"INV-123 hits the 180-day mark on DD-Mon; if unpaid you must reverse ₹X ITC."* Optional `reply "paid"` to suppress (needs a future `payment_confirmed_at` on `document_extractions` — flagged follow-on).

### 7.3 Section 17(5) blocked credits — reuse, don't rebuild
Extract the existing 17(5) reasoning from `lib/assistant.ts` into a pure `lib/gst/blocked.ts: classifyBlockedCredit(lineItems)`; both the assistant and `recon()` call it. Cross-check 2B's own `itcavl='N'` + `itc_rsn` — if 2B says 17(5), trust 2B and skip the line-item call.

---

## 8. Reconciliation engine + IMS

### 8.1 Matching (`document_extractions` where `direction='purchase'` ↔ `gstr2b_documents`)
Canonical key `(ctin_canon, inum_norm, idt, txval_bucket)`:
- **`ctin_canon`** — uppercase, strip non-alphanumerics, validate the 15-char GSTIN regex; keep PAN (chars 3–12) for the gstin-mismatch pass.
- **`inum_norm`** — uppercase, strip whitespace + `-_/\.#`, drop leading zeros on the final numeric segment, strip trailing FY suffix `/?20\d\d-?\d\d$`; keep `inum_core` (longest digit run) for fuzzy fallback.
- **Tolerances:** `txval` match if `abs(books−2b) ≤ max(1.00, 0.005×2b.txval)`; same for tax total; date exact in pass 1, `≤7 days` in fuzzy.
- **Amendments:** fold `b2ba` onto base `b2b` (latest wins) before matching (record `variance.amended_from`); `cdnr`/`cdnra` matched as their own documents.
- **Passes:** (1) exact key + tolerances → `matched` (or `blocked_credit`/`rcm`); (2) same key, off-value/date → `value_mismatch`/`date_variance`; (3) fuzzy PAN + Levenshtein≤2 → `gstin_mismatch`/`probable`; none → `missing_in_2b`; unused 2B docs → `missing_in_books`; then `flag_duplicates()`.

### 8.2 Buckets → Message-3 consequence (Hinglish, money in `*asterisks*`)
`matched` (eligible, silent/rolled-up) · `probable` (hold, "confirm so I lock ITC") · `missing_in_2b` (hold, "🚨 *₹X* at risk — vendor hasn't filed") · `missing_in_books` (n/a, "appeared in 2B, send the bill or reject in IMS") · `value_mismatch` (hold) · `gstin_mismatch` (hold) · `date_variance` (eligible*, informational) · `duplicate` (hold, "counted once") · `blocked_credit` (ineligible, 17(5)) · `rcm` (hold, reverse-charge). `itc_at_risk` = sum over `missing_in_2b`+`probable`+`value_mismatch`.

### 8.3 The 14th gate — necessary but insufficient (CONFIRMED)
2B generates on the **14th** of the month after the period (and 14th-after-quarter-end for QRMP). Gate scheduled `missing_in_2b` flagging on `day≥14 IST` so a not-yet-generated 2B doesn't read as "everyone missing." **But the gate does NOT eliminate false positives:**
- **Late monthly filers** (GSTR-1 after the 11th) land in the *following* month's 2B — flagged as missing though they will/did file.
- **QRMP suppliers** especially break the monthly assumption: month-3 B2B can't go via IFF at all and appears only after the quarterly GSTR-1; months 1–2 IFF is optional. So a naive monthly `missing_in_2b` is wrong for up to ~2 of every 3 months for QRMP vendors.
- **Tuning signal:** use `/public/pref` (QRMP filing preference) and `/public/rettrack` (return tracking) to distinguish a genuinely-at-risk invoice from a not-yet-due QRMP/late filer before crying wolf.

### 8.4 2B fetch state machine (`lib/gst/gstr2b.ts`)
`gen2b` (force) → poll `get2b` with backoff (5s/10s/20s, cap ~2min): `RET2B1023`→continue, `RET2B1016`→NO_DATA, ready→break → paginate `/gstr2b/all` by `filenum` until `fc` → upsert. Parse top-level `gstin/rtnprd/gendt/fc/chksum`; `cpsumm[]` → supplier rows (`supfildt=null` = missing-in-2b early warning); `docdata.b2b[].inv[]` / `.cdnr[].nt[]` → per-doc rows incl. `imsStatus`; `itcsumm` → period roll-up + sanity cross-check. **Errors arrive inside HTTP 200** — route through `classifyGstnEnvelope`.

### 8.5 IMS — corrected action model (the wedge)
Build against the **verified GSTN/GSP-agnostic IMS contract** (Adaequare/Sandbox.co.in), behind a thin adapter so WhiteBooks path/field differences are a one-file change.

- **Six verbs** (not five): Get Invoice **Count**, Get Invoices, Save IMS Action, Reset IMS Action, Get Request Status, Get File Details.
- **Action flags = `A/R/P` ONLY** (Accept/Reject/Pending). **`D`/deemed is NOT an action** — it's a system-computed status assigned on inaction; represent it as derived state / read it from 2B `imsStatus`, never send it. **`no_action`/reset is a separate `RESET` request** (`rst_req_typ: RESET`), not an action value.
- **Deemed-acceptance (post-Oct-2025, CORRECTED):** both invoices **and** credit notes are **deemed accepted if no action is taken**; only the allowable *pending window* differs:
  - **Regular invoices:** can stay **pending across multiple periods**, bounded only by the §16(4) deadline (NOT one period).
  - **Credit notes + specified records** (upward CN amendments; downward CN amendment where original CN rejected; downward Invoice/DN amendment where original accepted & 3B filed; ECO-doc downward amendments): **pending limited to ONE tax period**, then deemed accepted. (This CN-pending ability is new in Oct-2025; older "CN cannot be pending" docs are stale.)
- **The IMS save `hash` comes from the IMS Get-Invoices read, NOT the 2B pull (REFUTED that 2B carries a reusable save-hash).** `imsStatus` IS on the 2B doc (fine to read), but the actionable `hash` is on the separate IMS read. So the prompt→action flow must call `getImsInvoices` to obtain the `hash` before `saveImsAction`. Budget that extra read in Phase 4; treat the IMS read as authoritative for both current action state and `hash`.
- **Excluded from IMS** (visible but locked): ineligible-ITC docs (POS-rule/16(4)) and RCM. **The IMS prompt must skip `blocked_credit` and `rcm` buckets.**
- **WhiteBooks IMS paths/fields are UNCONFIRMED** (WhiteBooks confirms IMS only in marketing; its OpenAPI omits IMS; Swagger not machine-readable). **Verify against live WhiteBooks Swagger/support before Phase 4:** exact paths, single-letter vs spelled-out flags, the checksum field name (`hash` vs `chksum`), and whether it's echoed in the save response. Keep `lib/gst/ims.ts` GSP-agnostic.

### 8.6 WhatsApp IMS loop (semantic, reuse `lib/assistant.ts`)
A 2B invoice is actionable when `ims_status ∈ {no-action, P}` and not excluded. Recommended action by bucket: `matched`→Accept; `missing_in_books`→Reject/Pending; `value_mismatch`/`gstin_mismatch`/`probable`→Pending. **Batch** prompts (one numbered digest per recon run), each writing an `ims_actions` row (`prompted_at`, `whatsapp_msg_id`, `ims_hash`). Capture replies via a new `ims_action` router category in `routeQuestion` (Gemini Flash, `temperature:0`, structured output), pre-loading open `ims_actions` context → `{intent, target_ref, remarks?}` — handles "reject 2", "pending sab", "haan claim kar lo". **Confirm before posting** when the decision diverges from the recommendation (e.g. rejecting a matched invoice) — IMS affects a statutory return. Post: `saveImsAction({hash, action, remarks})` → poll `getImsRequestStatus` → on success refresh `ims_status` + WhatsApp confirm. A nightly "deemed-accepted countdown" warns before the 14th about still-`no-action` docs.

---

## 9. Message 2 / Message 3 integration

- **Message 2 (Phase 1, vendor-active, no consent):** in `runExtractionAsync` after `saveExtraction`, before `sendMessage`, if `direction==='purchase' && vendor_gstin`, call `searchGstin` and append one line (`✅ Vendor GST active` / `🚨 Vendor GST cancelled — ITC can't be claimed`). Best-effort: if `/public/search` fails, send Message 2 unchanged (never block the receipt). Extend `formatExtractionMessage(r, vendorStatus?)`.
- **Message 3 (Phase 3, ITC status):** a **separate** message from the recon loop (`gst-fetch-2b`), NOT the inbound webhook (2B isn't available until ~the 14th). Per-user digest: confirmed ITC, at-risk (with §16(4) countdown), missing-in-books. Also upgrades `lib/assistant.ts`: add a `data_need: 'reconciliation_status'` branch so the router answers "which vendors haven't filed?" for real once `reconciliation_results`/`gstr2b_snapshots` exist.

---

## 10. Phase 0–4 sequenced checklist

### Phase 0 — Provision + de-risk (mostly ops/user-action; blocks everything)
- [ ] **(user)** Resolve §0.1 GSP-canonical decision (WhiteBooks vs MasterGST). If WhiteBooks → schedule the `v2.0` re-consent.
- [ ] **(user/whitebooks-support)** Ask WhiteBooks in writing: is the IP allow-list enabled on our plan? does prod validate the `ip_address` header vs TCP source IP or is it audit-only? how many IPs / change-lead-time? any prod-onboarding IP rule?
- [ ] **(user)** `heroku addons:create quotaguardstatic:starter -a reakon-auth` (Micro $19, NOT Enterprise/Mumbai by default); capture **both** static IPs.
- [ ] **(user/whitebooks-support)** Register **both** QuotaGuard IPs on the WhiteBooks PROD account.
- [ ] **(user)** Generate `GST_TOKEN_ENC_KEY` (`openssl rand -base64 32`); set it + WhiteBooks creds/base-url/email + `GST_EGRESS_IP` + `GST_PROVIDER` on `reakon-auth`. Keep `QUOTAGUARDSTATIC_URL` **prod-only**.
- [ ] **(eng)** Build `lib/gst/proxy.ts` + `lib/gst/http.ts` with the **per-request dispatcher** and the **string-URL** rule; use Node-24-bundled `undici`.
- [ ] **(eng)** **Deployed smoke assertion:** ipify-through-`wbFetch` returns a registered QuotaGuard IP (catches any Next-15 dispatcher strip).
- [ ] **(eng)** Run the §2.4 header-mismatch experiment on `/public/search` with Reakon's own GSTIN; record the IP-validation rule.
- [ ] **(eng)** Build `lib/gst/crypto.ts` (AES-256-GCM) + `lib/gst/errors.ts` (tolerant, fail-closed classifier).

### Phase 1 — Public GSTIN validation → PROD immediately (no consent, read-only)
- [ ] `searchGstin` in `whitebooks.ts`; wire Message-2 vendor line in `runExtractionAsync`; wire onboarding GSTIN validation.
- [ ] Build `app/dashboard/onboarding` (collect GSTIN + `gst_username`; redirect when `users.gstin IS NULL`); add `users.gst_username` column via MCP.
- [ ] Confirm `/public/search` returns through the proxy and the prod allowlist accepts the IP.

### Phase 2 — Taxpayer consent OTP chain (sandbox → prod)
- [ ] Apply the corrected `gst_credentials` migration via MCP (drop/repurpose `refresh_token_enc`→`txn_enc`; `status` enum; indexes).
- [ ] `auth.ts` (otprequest → authtoken → **re-stamp** refresh via `txn` header → logout), encrypted persistence, circuit-breaker on re-OTP.
- [ ] `pending_otp` branch in `app/api/whatsapp/inbound/route.ts` (before `answerQuestion`; never hash/log OTP).
- [ ] `gst-refresh-tokens` cron (10-min, atomic claim, 20-min-early); add npm script + Scheduler job.
- [ ] Surface the **30-day Manage-API-Access** onboarding instruction.
- [ ] Build/test on sandbox (OTP `575757`), then one real consent with the user's own GSTIN. **Gate on the WhiteBooks-named consent (§0.1).**

### Phase 3 — 2B fetch + reconcile + Message 3 (sandbox → prod, post-14th)
- [ ] Apply recon/2B tables via MCP (consolidated §4.2; do **not** double-apply an overlapping `20260620` migration).
- [ ] `lib/gst/gstr2b.ts` state machine; **pin the real WhiteBooks 2B envelope + chksum behavior in sandbox** (does `/gstr2b/all` return a content-mutating `chksum`? if not, server-hash).
- [ ] `lib/gst/recon.ts` + `lib/gst/legal.ts` (§16(4) with `/public/rettrack` clamp) + `lib/gst/blocked.ts` (pure, unit-test first against synthetic 2B + real `document_extractions`).
- [ ] `gst-fetch-2b` cron (daily, day≥14 IST, chunked, idempotent); npm script + Scheduler job; QRMP/late-filer tuning via `/public/pref` + `/public/rettrack`.
- [ ] Message 3 digest + assistant `reconciliation_status` branch.

### Phase 4 — IMS wedge (last)
- [ ] **Confirm WhiteBooks IMS paths/fields against live Swagger/support** (paths, A/R/P encoding, `hash` field name + echo behavior).
- [ ] `lib/gst/ims.ts` (6 verbs, A/R/P only, RESET separate); call `getImsInvoices` for the `hash` before save; skip `blocked_credit`/`rcm`.
- [ ] `ims_action` router category in `lib/assistant.ts`; batched WhatsApp prompts; confirm-before-divergent-post; save→poll loop; deemed-accepted countdown.
- [ ] Apply the corrected `ims_actions` schema (enum `A/R/P`; `ims_hash` from IMS read).

---

## 11. Risks & open decisions

**Open decisions (need the user):**
1. **GSP canonical identity** (WhiteBooks vs MasterGST) — legal docs and the build target contradict each other; drives a possible `v2.0` re-consent.
2. **Egress sizing** — confirm WhiteBooks' IP-allowlist + header-validation rules before paying for anything above QuotaGuard Micro; flip the default *away* from Enterprise/Mumbai.
3. **IMS audit retention** — should `ims_actions` survive user-erasure (DPDP cascade currently deletes them)?
4. **Rule 37** — add `payment_confirmed_at` to `document_extractions` for precise reversal tracking, or stay surface-only for v1?

**Risks carried as "verify in sandbox/prod" (not settled facts):**
- `ip_address` header enforcement (run the §2.4 experiment; prod-only — sandbox won't catch it).
- QuotaGuard dedicated-Mumbai-IP availability/price (if ever needed) — internally inconsistent in QuotaGuard's own docs.
- WhiteBooks response envelope field names (tolerant + fail-closed classifier until pinned against `apisandbox.whitebooks.in`).
- Refresh = re-stamp (no separate refresh token) — high-confidence from the GSTN contract, confirm against sandbox.
- WhiteBooks IMS surface — marketing-only; verify before Phase 4.
- 2B `chksum` presence/mutation — verify before relying on it for idempotency/versioning.
- §16(4) overrides (s.16(5)/(6)) and early-GSTR-9 clamp — present countdowns as indicative/CA-verify, not advice.
- QRMP/late-filer false positives — the 14th gate is necessary but insufficient; tune with `/public/pref` + `/public/rettrack`.