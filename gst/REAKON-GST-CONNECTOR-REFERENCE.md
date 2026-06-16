# Reakon GST Connector — Master Reference

> Single consolidated reference for building Reakon's GST connector. Assembles every
> document and link shared during planning, cross-checked against live sources and
> supplemented with original research.
>
> **Status:** Planning / reference only. No connector code written yet.
> **Last assembled:** 2026-06-16.

---

## 0. Source material consolidated here

| # | Source | Type | What it gave us |
|---|--------|------|-----------------|
| 1 | WhiteBooks build reference (`Reakon × WhiteBooks GST API`) | Pasted doc | Marketing-vs-reality, call sequence, landmines |
| 2 | `Return-Filing-through-API_v1.1.docx` | GSTN official | Return-filing flows, async/checksum model |
| 3 | `whitebooks-gst-api-documentation.docx` | WhiteBooks ASP doc | Onboarding steps, header glossary, 6h token |
| 4 | `Released_API_List_20231218.xlsx` | GSTN/WhiteBooks | Pinned GSTN-native endpoints + WhiteBooks availability |
| 5 | WhiteBooks live Swagger (GSTR2A / GSTR2B paste) | WhiteBooks Swagger | Exact 2A/2B wrapper paths + params |
| 6 | `https://apisandbox.whitebooks.in` | Base URL | Sandbox host |
| 7 | Original web research | This session | OpenAPI verification, Sandbox.co.in, IMS, reconciliation rules |

---

## 1. Background — the GSP/ASP model and what Reakon needs

The GSTN (GST Network) does not let arbitrary apps call it directly. Access is intermediated:

- **GSP (GST Suvidha Provider)** — licensed by GSTN, holds the secure pipe, carries the
  GSTN cryptography (AES/RSA/HMAC signing) **server-side**.
- **ASP (Application Service Provider)** — that's **Reakon**. We get `client_id`/`client_secret`
  from a GSP and call its REST wrapper with plain JSON. No client-side crypto.
- **Taxpayer** — Reakon's customer. They authorise data access via an OTP→token chain.

**Auth has two independent layers (true for every GSP):**
1. The GSP authenticates **Reakon** (client_id/client_secret).
2. The taxpayer authorises **their own data** (OTP → auth token).
   Public lookups need only #1; returns/2B/2A/IMS need both.

**Reakon v1 = reconcile + (later) IMS. NOT filing.** We read GSTR-2B / 2A / 1 and act on IMS.
Ignore every `save*` / `submit*` / `file*` endpoint — those file returns, which Reakon does not do.

---

## 2. GSP options — WhiteBooks vs Sandbox.co.in

### WhiteBooks (`whitebooks.in`) — the primary candidate
- Direct GSP. Header-based auth. **Onboarding is support-gated** (not self-serve, see §3.3).
- Public OpenAPI spec **omits** GSTR-2B paths, but the **live Swagger and the Released-API-List
  confirm 2B is fully available** (§3.6). Their build-marketing oversells (fake SDKs, wrong OAuth story).

### Sandbox.co.in (`developer.sandbox.co.in`) — strong alternative
- A **TSP on top of Quicko GSP** (one extra hop) but with **fully public, developer-first docs**.
- Auth: `x-api-key` + taxpayer session token. Path-versioned REST.
- **GSTR-2B publicly documented** (full response schema in §5) and **explicit IMS support**.
- Server-side crypto like WhiteBooks.

### Recommendation
Build a **thin, GSP-swappable REST client** so the choice is not a one-way door. Sandbox.co.in's
public 2B+IMS docs de-risk the build; WhiteBooks is fine and possibly already a relationship.
**Open decision — not yet made.**

---

## 3. WhiteBooks API — full reference

### 3.1 Base URLs
- **Production:** `https://api.whitebooks.in`
- **Sandbox:** `https://apisandbox.whitebooks.in`
- **Sandbox taxpayer OTP is always `575757`.**

### 3.2 Marketing vs. reality (build against the live Swagger, not the glossy pages)

| Marketing claim | Reality (live Swagger / spec) | Verdict |
|---|---|---|
| "OAuth 2.0 bearer token, refresh via `POST /oauth/token`" | No OAuth endpoints. Auth is `client_id`+`client_secret` **headers** + GSTN OTP→authtoken | Marketing wrong — build header-based |
| Node `whitebooks-sdk` / Python `whitebooks` / Java on Maven | **Packages do not exist (404)** | Fiction — call REST directly |
| `POST /api/v1/gstr2b/fetch` | Real path is `GET /gstr2b/all` (+ `gen2b`/`get2b`) | Use the Swagger paths |
| "From ₹5,999/yr" vs "Custom — contact sales" | Treat as **contact-sales**; get pricing in writing | — |

### 3.3 Onboarding (support-gated — has lead time)
1. Sign up as **ASP** on WhiteBooks.
2. **Call customer support to enable the account** (dashboards/nav unlock after this).
3. **Create credentials** → get `client_id` / `client_secret` from the Credentials tab.
4. **Call support again to enable the sandbox account.**

### 3.4 Headers & params glossary
**Every authenticated call carries these headers:**
- `client_id`, `client_secret` — Reakon's ASP credentials
- `gst_username` — the **taxpayer's** GST portal username
- `state_cd` — first 2 digits of the taxpayer's GSTIN
- `ip_address` — originating IP (⚠️ see landmines — prod allowlists this)
- `txn` — transaction id (received in the auth call; idempotency/trace)

**Common query params:**
- `email` — Reakon's registered WhiteBooks account email (required on nearly everything)
- `gstin` — the taxpayer's GSTIN
- `retperiod` / `rtnprd` / `ret_period` — return period, **MMYYYY** (e.g. `052026`). ⚠️ exact key varies per endpoint.
- `fy` — financial year `YYYY-YY`
- `ctin` — counterparty GSTIN (filter)
- `ek` — encryption key from a file-details response (for large/encrypted file download)

### 3.5 Authentication chain
| Op | Method | Path | Notes |
|---|---|---|---|
| Request OTP | GET | `/authentication/otprequest` | Returns **TXN**; GSTN sends OTP to taxpayer email/SMS |
| Get auth token | GET | `/authentication/authtoken` | Pass `otp` + `txn`. **Sandbox OTP `575757`** |
| Refresh token | GET | `/authentication/refreshtoken` | **Token lasts 6 hours** — refresh before expiry |
| Logout | GET | `/authentication/logout` | End session |
| OTP for EVC | GET | `/authentication/otpforevc` | EVC-signed *filing* only — not needed for reads |

```bash
# Step 1 — OTP to the taxpayer (returns TXN)
curl -G 'https://apisandbox.whitebooks.in/authentication/otprequest' \
  --data-urlencode 'email=you@reakon.in' \
  -H 'gst_username: TAXPAYER_GST_USERNAME' -H 'state_cd: 29' -H 'ip_address: 1.2.3.4' \
  -H 'client_id: ...' -H 'client_secret: ...'

# Step 2 — exchange OTP (sandbox 575757) + TXN for the auth token
curl -G 'https://apisandbox.whitebooks.in/authentication/authtoken' \
  --data-urlencode 'email=you@reakon.in' --data-urlencode 'otp=575757' \
  -H 'gst_username: TAXPAYER_GST_USERNAME' -H 'state_cd: 29' -H 'ip_address: 1.2.3.4' \
  -H 'txn: reakon-0001' -H 'client_id: ...' -H 'client_secret: ...'
```

**Session keep-alive strategy (DECIDED — "lean 30-day re-OTP"):** the auth token is only 6h, so the
connector runs **two tiers**:
1. **Silent refresh tier** — a background job calls `refreshtoken` on a timer (<6h) to keep the session
   alive with no user involvement.
2. **Re-OTP tier** — when the refresh chain finally breaks, proactively WhatsApp the user:
   *"Your GST session expired — reply with the OTP when you need it."* OTP entry is over **WhatsApp**.

> ⚠️ **Verify in sandbox:** the GSTN hard cap on how long a session can be kept alive by refresh before a
> re-OTP is forced. The ~30-day target is the goal; the actual cap may be shorter. The UX holds either way —
> only the re-OTP frequency depends on it. Store per-user: `auth_token`, `refresh_token`, `token_expires_at`,
> `session_started_at`.

### 3.6 GSTR-2B (the core read) — exact Swagger paths ✅
**Flow: `gen2b` (optional, on-demand) → poll `get2b` → fetch `/gstr2b/all`.**

| Op | Method | Path | Params |
|---|---|---|---|
| Get all 2B details | GET | `/gstr2b/all` | query: `gstin`, `rtnprd`, `filenum` (pagination), `email` + 6 headers |
| Generate 2B on demand | PUT | `/gstr2b/gen2b` | headers incl. `gstin`, `ret_period` (MMYYYY); JSON body → returns internal txn id |
| Get 2B generation status | GET | `/gstr2b/get2b` | query: `gstin`, `int_tran_id`, `email` |

```bash
curl -G 'https://apisandbox.whitebooks.in/gstr2b/all' \
  --data-urlencode 'email=you@reakon.in' --data-urlencode 'gstin=29AAAAA0000A1Z5' \
  --data-urlencode 'rtnprd=052026' --data-urlencode 'filenum=1' \
  -H 'gst_username: ...' -H 'state_cd: 29' -H 'ip_address: 1.2.3.4' \
  -H 'txn: reakon-0002' -H 'client_id: ...' -H 'client_secret: ...'
```
> `gen2b` means Reakon is **not strictly bound to wait for the 14th** — but real content still
> depends on suppliers having filed their GSTR-1. (2B data shape → §5.)

### 3.7 GSTR-2A (live cross-check) — full endpoint set
All `GET`, auth = `email`+`gstin`+`retperiod`(MMYYYY) + 6 headers, optional `ctin` / `fromtime`(DD-MM-YYYY):

`/gstr2a/b2b` · `/gstr2a/b2ba` · `/gstr2a/cdn` · `/gstr2a/cdna` · `/gstr2a/impg` (import of goods) ·
`/gstr2a/impgsez` (import from SEZ) · `/gstr2a/tcs` · `/gstr2a/tds` ·
`/gstr2a/amdhist` (Bill of Entry: `portcode`+`benumber`+`bedate`) · `/gstr2a/ecom` · `/gstr2a/ecoma` · `/gstr2a/isd`

### 3.8 Public endpoints (only client creds — zero taxpayer consent)
| Op | Method | Path | Key params |
|---|---|---|---|
| **Search Taxpayer (GSTIN validation)** | GET | `/public/search` | `gstin`, `email` |
| View & track returns | GET | `/public/rettrack` | `gstin`, `fy`, `email` |
| Filing preference (QRMP etc.) | GET | `/public/pref` | `gstin`, `fy`, `email` + `state_cd`, `ip_address` |

```bash
curl -G 'https://apisandbox.whitebooks.in/public/search' \
  --data-urlencode 'email=you@reakon.in' --data-urlencode 'gstin=29AAAAA0000A1Z5' \
  -H 'client_id: ...' -H 'client_secret: ...'
```

### 3.9 GSTR-1 reads (supplier-side; "did the vendor file?")
`GET /gstr1/...` with `gstin`+`retperiod`+`email` (+ optional `actionrequired=Y/N`, `ctin`):
`/gstr1/b2b` · `/b2ba` · `/b2cl` · `/cdnr` · `/cdnra` · `/retsum` · `/dociss` · `/exp` · `/b2cs` etc.

### 3.10 Out-of-scope-for-v1 (filing) — do NOT build
GSTR-1 `retsave`/`retsubmit`/`retfile`/`retevcfile`/`reset`, GSTR-3B save/offset/file,
GSTR-2X, GSTR-4/5/6/7/8/9/9C, ITC-03/04, CMP, Payment, Ledger, e-Invoice. All noise for Reakon v1.

### 3.11 "ALL" utility endpoints (WhiteBooks ASP doc)
`/all/filedet` (file details) · `/all/largefile` (large-file upload URL, activates in ~2h) ·
`/all/latefee` · `/all/docdwld` (document download) · `/all/proceedfile` · `/all/savepref` · `/all/getpref`.

---

## 4. The GSTN-native contract (the layer beneath every GSP)

**Canonical source of truth, above any GSP Swagger:** `developer.gst.gov.in/apiportal/taxpayer/returns`.
When GSP docs disagree, this arbitrates.

### 4.1 Patterns the connector client MUST handle
- **Async/sync split:** `save*` calls are **async** → return a **ref id** → poll "Get Return Status"
  (`taxpayerapi/v1.1/returns?action=RETSTATUS&ref_id=`). `file*` calls are **sync** → return an **ARN**.
  Reads (`get*`) are sync.
- **Checksum action model:** get-calls return a per-invoice **checksum**; you act by sending
  **checksum + flag** — `Accept-A / Reject-R / Modify-M / Uploaded-U / Pending-P`. The buyer app may
  generate checksums on its own purchase register for auto-reconciliation (GSTN-published algorithm).
  **This is exactly the IMS action + reconciliation path** (§6).
- Same invoice can be uploaded by supplier and buyer (late-filing); on submit, first-submitter wins,
  the other gets a duplicate error. Action is **invoice-level**, not line-item level (modify = resend whole invoice flagged `M`).

### 4.2 ⚠️ Legacy caveat
The GSTN return-filing doc describes **GSTR-2 and GSTR-3, which were suspended in 2017 and never rolled
out.** Do **not** build against `saveGSTR2`/`fileGSTR2`/`fileGSTR3`. The current monthly flow is:

```
GSTR-1 (supplier files outward)
  → GSTR-2B (static ITC auto-draft, generated ~14th, READ-ONLY)   ← Reakon reads
  → IMS (Accept/Reject/Pending)   ← mandatory since 1 Apr 2026; the modern revival
                                     of GSTR-2's accept/reject design
  → GSTR-3B (summary return: save → offset → file)
```

### 4.3 Pinned GSTN-native endpoints (from `Released_API_List_20231218.xlsx`)
Sample/sandbox host `https://devapi.gst.gov.in`. "WB" = Available in WhiteBooks.

| Purpose | GSTN-native endpoint | WB |
|---|---|---|
| ASP access token | `commonapi/v0.2/authenticate` (action=ACCESSTOKEN) | Y |
| **Search Taxpayer** (GSTIN validation) | `commonapi/v1.2/search?action=TP&gstin=` | Y |
| Taxpayer auth chain | `taxpayerapi/v1.0/authenticate` (OTPREQUEST/AUTHTOKEN/REFRESHTOKEN/LOGOUT) | Y |
| Track status (async poll) | `taxpayerapi/v1.1/returns?action=RETSTATUS&ref_id=` | Y |
| **GSTR-2B** | `taxpayerapi/v3.0/returns/gstr2b?action=B2B&gstin=&rtnprd=MMYYYY&file_num=` | **Y** |
| GSTR-2A | `taxpayerapi/v2.1/returns/gstr2a?action=B2B\|CDN\|ISD\|IMPG\|B2BA\|CDNA…` | Y |
| GSTR-1 reads | `taxpayerapi/v4.0/returns/gstr1?action=B2B\|CDNR\|B2BA\|CDNRA\|RETSUM…` | Y |
| GSTR-3B (out of scope) | `taxpayerapi/v4.0/returns/gstr3b` (save/offset/file); v3.1 OPENINGBAL/CLOSINGBAL | Y |

> **IMS is absent from this list** — the file is dated 2023-12-18, before IMS launched (Oct 2024).
> Pull IMS endpoints from current GSTN IMS API docs / a GSP that exposes them (Sandbox.co.in does).

### 4.4 GSTN return-filing flows (condensed, from the official doc — context only, NOT v1 scope)
- **GSTR-1:** `saveGSTR1` (upload) → `submitGSTR1` (freezes) → `getGSTR1Summary` → `fileGSTR1` (sync, ARN).
- **GSTR-2 (suspended):** get auto-populated B2B/CDN with `actionrequired=Y` → `saveGSTR2` with
  accept/reject/modify/pending + ITC details → submit → file. **This is conceptually today's IMS.**
- **GSTR-3B (current summary return):** `saveGSTR3B` → `getGSTR3B` (tax payable/liability) →
  `offsetLiability` → `getGSTR3B` (final) → `fileGSTR3B`.
- **Checksum reconciliation note (verbatim intent):** for taking action one uses the checksum from
  get-calls; the buyer app may generate its own checksums on its purchase register for automatic
  reconciliation (algorithm shared by GSTN), but it is not mandatory for taking action.

---

## 5. GSTR-2B response shape (from Sandbox.co.in's public 2B docs — GSTN contract, GSP-agnostic)

`retperiod`/`rtnprd` is **MMYYYY**; wrong format returns empty, not an error.

- **Top:** `gstin`, `rtnprd`, `gendt` (generation date), `version`, `fc` (file count → paginate), `chksum`.
- **`cpsumm`** — supplier-level summary: `b2b`, `b2ba` (amendments), `cdnr`. Each:
  `ctin` (supplier GSTIN), `trdnm`, `supprd`, `supfildt` (filing date), `ttldocs`, `txval`,
  `cgst/sgst/igst/cess`, `itcavl` (Y/N).
- **`docdata`** — invoice-level:
  - B2B `inv[]`: `inum`, `dt`, `typ`, `val`, `txval`, taxes, `pos`, **`itcavl`**, `rev`+`rsn` (reversal),
    **`imsStatus`**, `irn`+`irngendate`, `srctyp` (e-Invoice/manual).
  - CDNR `nt[]`: `ntnum`, `dt`, `typ` (C/D), `txval`, taxes, `itcavl`.
- **`itcsumm`** — available vs unavailable across `revsup` / `nonrevsup` / `othersup`.
- **Errors arrive inside HTTP 200:** `RET2B1023` = "2B being generated, retry later" · `RET2B1016` = "no data".

---

## 6. IMS (Invoice Management System) — Reakon's strongest wedge

**Mandatory for all GST-registered taxpayers since 1 April 2026 — it is live now.**

For each invoice/CDN a supplier files (GSTR-1/1A/IFF), the recipient must **Accept / Reject / keep
Pending** in IMS *before* GSTR-2B is finalised:
- **Accept** → "ITC Available" in 2B → auto-fills GSTR-3B eligible ITC.
- **Reject** → "ITC Rejected" in 2B.
- **Pending** → deferred, claimable later but not past the Section 16(4) limit (§8).
- **No action by the 14th → DEEMED ACCEPTED.** This default is the risk: bad/duplicate invoices silently become claimed ITC.

2B records now carry an **`imsStatus`** field per invoice. IMS actions (save Accept/Reject/Pending) are
exposed via GSP APIs (Sandbox.co.in confirms IMS; Adaequare exposes IMS APIs). The **checksum action
model** (§4.1) is how the save works.

**Why it's the wedge:** Reakon already reads bills over WhatsApp and extracts fields. With IMS it closes
the loop in chat — *"📄 Bill from X matches a 2B invoice → reply ACCEPT / REJECT / PENDING"* and actions
it on the portal. No competitor does WhatsApp-native IMS, and IMS is now a mandatory monthly chore for
every GST business.

---

## 7. Reconciliation engine (purchase register ↔ GSTR-2B)

Reakon's purchase register **already exists** as the `document_extractions` table (WhatsApp bills → Gemini OCR).

- **Match key:** supplier GSTIN + invoice number + date + taxable value + tax breakup.
- **Exact + fuzzy** (vendors split/consolidate POs; invoice-number formatting varies).
- **Amendment-aware:** link B2BA / CDNR to avoid duplicate or missed credits.
- **Tolerances:** ignore rounding diffs; flag large variance; date tolerance for month-end carryover.
- **Exception buckets:** matched · probable · missing-in-2B (vendor didn't file → ITC at risk) ·
  missing-in-books · value mismatch · GSTIN mismatch · date variance · duplicate · blocked-credit · RCM.
- **ITC tagging:** eligible / ineligible / hold.

---

## 8. Legal rules the engine must encode

- **2B generation:** ~**14th** of the month for the prior period (also the IMS deemed-acceptance cutoff).
  Gate the recon loop on this date; earlier pulls return empty/last period. (WhiteBooks `gen2b` can force
  generation, but content still needs supplier filings.)
- **Section 16(4) deadline:** ITC for an invoice is claimable only until **30 Nov of the following financial
  year** (or annual-return filing, whichever earlier). After that the credit is **lost** — this is the
  countdown Reakon protects.
- **180-day rule (Rule 37):** if the recipient doesn't pay the supplier (value+tax) within **180 days** of
  invoice date, ITC must be reversed (reclaimable on payment).
- **Section 17(5) blocked credits:** motor vehicles, food & beverages, beauty/health services, club
  memberships, works contract for immovable property, personal consumption — ITC not allowed.
  (Reakon already answers this from extracted line items in the WhatsApp assistant — no connector needed.)

---

## 9. Reakon execution plan (phased by taxpayer friction)

```
WhatsApp bill → lib/gemini.ts (extract) → document_extractions   [EXISTS]
                                           = the "purchase register"
                                                  │
                      NEW: lib/gst/* (thin REST client, GSP-swappable)
                                                  │
   ┌───────────────┬────────────────────┬─────────────────────────┐
   │ /public/search │ 2B fetch + recon   │ IMS accept/reject        │
   │ (no consent)   │ (needs consent)    │ (needs consent)          │
   └──────┬─────────┴─────────┬──────────┴────────────┬─────────────┘
          │                   │                       │
   Msg 2 gains          Msg 3 (ITC status)        WhatsApp ACCEPT/
   "vendor active?"     UNBLOCKED                 REJECT loop = wedge
```

- **Phase 0 — Decide & provision (no code):** pick GSP; complete support-gated onboarding; get sandbox
  creds; **solve Heroku static egress IP** (dynos have no fixed outbound IP; the `ip_address` header is
  required and prod GSPs allowlist it → QuotaGuard Static / Fixie / proxy); get pricing in writing.
- **Phase 1 — Public GSTIN validation (ship first, no consent):** `lib/gst/client.ts` (thin, swappable) +
  `/public/search`. Validate vendor GSTIN post-extraction → Message 2 gains
  `✅ Vendor GST active` / `🚨 Vendor GST cancelled — ITC can't be claimed`. Also validates the owner's
  own `users.gstin` at onboarding.
- **Phase 2 — Taxpayer consent (OTP chain):** `gst_credentials` table (gst_username, state_cd, encrypted
  auth_token, refresh_token, expiry). OTP flow (decide WhatsApp vs dashboard). **6-hour** token-refresh job.
- **Phase 3 — 2B fetch + reconciliation + Message 3:** `gstr2b_snapshots` + `reconciliation_results`
  tables. Recon engine (§7). Scheduled loop pulls 2B after the 14th, reconciles, pushes Message 3
  (claimable / at-risk / Section-16(4) countdown). Also upgrades the WhatsApp assistant's data questions.
- **Phase 4 — IMS (the wedge):** read pending IMS items, surface in WhatsApp, reply ACCEPT/REJECT/PENDING,
  action via API (checksum model).

> **DB note:** all schema changes go through the terminal Claude's Supabase MCP (project
> `bzfmiumwpuelozrlhsvf`), not by hand.

---

## 10. Decisions

### Decided (2026-06-16)
1. **GSP = WhiteBooks** (all source docs are WhiteBooks; build GSP-swappable anyway).
2. **Build on sandbox first** — `apisandbox.whitebooks.in`, OTP `575757`.
3. **Heroku static egress IP = QuotaGuard Static** add-on (for the required `ip_address` header / prod allowlist).
4. **OTP entry surface = WhatsApp** (silent refresh + proactive re-OTP prompt — see §3.5).
5. **Session model = lean ~30-day re-OTP** via background refresh, WhatsApp prompt on expiry (§3.5).

### Deferred ("we'll see")
6. **Roadmap order** — 2B/reconciliation first vs IMS first.
7. **GSTIN collection at onboarding** — how/when to capture `users.gstin`.

### Action (not a decision)
8. **Pricing** — get per-call / per-GSTIN from WhiteBooks in writing.

### To verify in sandbox (Phase 0)
9. GSTN hard cap on session keep-alive before forced re-OTP (drives re-OTP frequency, not the design).
10. WhiteBooks' exact 2B wrapper behaviour (`gen2b`/`get2b`/`all` round-trip) on a sandbox GSTIN.

---

## 11. Appendix — quick facts & sources

- **Sandbox base:** `https://apisandbox.whitebooks.in` · **Prod:** `https://api.whitebooks.in`
- **Sandbox taxpayer OTP:** `575757`
- **Return period format:** `MMYYYY` (e.g. `052026`)
- **Auth token lifetime:** 6 hours (refresh before expiry)
- **2B generation:** ~14th of the month (IMS deemed-acceptance cutoff)

**Sources of truth, in order (WhiteBooks):** live Swagger `whitebooks.in/swagger/` → Redoc `/docs/gst` →
spec `/openapi/gst.json` → post-signup dashboard PDF/XLSX.
**GSTN canonical:** `developer.gst.gov.in/apiportal/taxpayer/returns`.
**Alternative GSP docs:** `developer.sandbox.co.in/api-reference/gst`.
**IMS:** GSTN revised IMS advisory (`tutorial.gst.gov.in/downloads/news/revised_advisory_on_ims.pdf`).
