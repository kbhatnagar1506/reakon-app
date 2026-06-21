# GST API Payload Shapes

Confirmed against live production data: GSTIN 06AAJCV6335K1ZX, periods Jan 2026 (`012026`) and Dec 2025 (`122025`).

---

## GSTR-2B — Inward Supplies (ITC Statement)

**WhiteBooks path:** `GET /gstr2b/all`  
**Query params:** `gstin`, `rtnprd` (MMYYYY), `filenum` (integer, usually 1)  
**Generated:** 14th of following month; not available for unfiled periods.

### Nesting (CRITICAL — double-nested)

```
raw
└─ data
   ├─ chksum       "75a310..."        ← checksum lives at this level
   └─ data
      ├─ gstin     "06AAJCV6335K1ZX"
      ├─ rtnprd    "012026"
      ├─ version   "1.1"
      └─ docdata
         ├─ b2b[]                     ← B2B invoices (main ITC source)
         └─ cdnr[]                    ← Credit/Debit Notes Received
```

`raw.data.data.docdata.b2b` — **not** `raw.data.docdata.b2b` (the extra `.data` level is real).

### `b2b[]` entry shape

```json
{
  "ctin": "07AAEPA7172R1ZB",          // supplier GSTIN
  "trdnm": "MAKE MOST MARKETING CO",  // trade name (ONLY in 2B, not 2A)
  "supfildt": "11-02-2026",           // date supplier filed their GSTR-1
  "supprd": "012026",                 // period supplier filed for
  "inv": [
    {
      "inum": "139/2025-26",          // invoice number
      "typ": "R",                     // R=regular, SEZWOP, SEZWP, DE, EXPWOP, EXPWP
      "dt": "14-01-2026",             // invoice date
      "val": 31270,                   // total invoice value incl. GST
      "pos": "06",                    // place of supply (state code)
      "rev": "N",                     // reverse charge (Y/N)
      "itcavl": "Y",                  // ITC available (Y/N/T/O)
      "rsn": "",                      // reason if ITC unavailable
      "igst": 4770,
      "cgst": 0,
      "sgst": 0,
      "cess": 0,
      "txval": 26500,                 // taxable value
      "imsStatus": "A"               // IMS status: A=accepted, P=pending, R=rejected
    }
  ]
}
```

---

## GSTR-2A — Live Inward Supplies Feed

**WhiteBooks path:** `GET /gstr2a/{section}`  
**Query params:** `gstin`, `retperiod` (MMYYYY), `ctin` (optional, filter by supplier)  
**Sections confirmed:** `b2b` ✅ | `b2ba`, `cdn`, `cdna`, `isd`, `impg`, `impgsez` → "No document found" for this GSTIN.

### Nesting

```
raw
└─ data
   └─ b2b[]    ← directly at raw.data.b2b (single .data, NOT double)
```

### `b2b[]` entry shape

```json
{
  "ctin": "06AANCS6595E1ZV",   // supplier GSTIN
  "cfs": "Y",                  // counter-party filed status
  "cfs3b": "Y",               // counter-party filed 3B
  "fldtr1": "11-Feb-26",      // date supplier filed
  "flprdr1": "Jan-26",        // supplier's filing period
  "inv": [
    {
      "inum": "P/C/25-26/40928",
      "idt": "01-01-2026",     // invoice date (field name: idt not dt, unlike 2B)
      "val": 23552,
      "inv_typ": "R",
      "pos": "06",
      "rchrg": "N",            // reverse charge (field name: rchrg not rev, unlike 2B)
      "itms": [
        {
          "num": 1801,         // item serial number
          "itm_det": {
            "rt": 18,          // GST rate %
            "txval": 19960,
            "camt": 1796.4,
            "samt": 1796.4,
            "iamt": 0,
            "csamt": 0
          }
        }
      ],
      "chksum": "f96dae..."
    }
  ]
}
```

**Key differences 2A vs 2B:**
| Field | 2B | 2A |
|-------|----|----|
| Trade name | `trdnm` ✅ | ❌ absent |
| Invoice date key | `dt` | `idt` |
| Reverse charge key | `rev` | `rchrg` |
| Tax detail location | flat `igst/cgst/sgst/cess` on inv | nested `itms[].itm_det` |
| ITC availability flag | `itcavl` on inv | absent (use `cfs`/`cfs3b`) |
| IMS status | `imsStatus` on inv | absent |

---

## GSTR-1 B2B — Outward Supplies (Sales)

**WhiteBooks path:** `GET /gstr1/b2b`  
**Query params:** `gstin`, `retperiod` (MMYYYY)

### Nesting

```
raw
└─ data
   └─ b2b[]    ← raw.data.b2b (same single-level as 2A)
```

### `b2b[]` entry shape

```json
{
  "ctin": "07CCCCS6596G1ZL",  // buyer GSTIN
  "inv": [
    {
      "inum": "VPL/25/26/ICI/21",
      "idt": "29-01-2026",
      "val": 800394,
      "inv_typ": "R",
      "pos": "06",
      "rchrg": "N",
      "flag": "U",             // U=uploaded, A=amended
      "updby": "S",            // S=system/GSP, U=user
      "cflag": "N",
      "itms": [
        {
          "num": 1800,
          "itm_det": {
            "rt": 18,
            "txval": 678300,
            "camt": 61047,
            "samt": 61047
          }
        }
      ],
      "chksum": "3da21b..."
    }
  ]
}
```

---

## GSTR-1 HSN Summary

**WhiteBooks path:** `GET /gstr1/hsnsum`  
**Query params:** `gstin`, `retperiod` (MMYYYY)

### Nesting (CRITICAL — key is "hsn" not "hsnsum")

```
raw
└─ data
   └─ hsn                    ← key is "hsn" (NOT "hsnsum" to match the URL segment)
      ├─ flag    "N"
      ├─ chksum  "44f8db..."
      ├─ hsn_b2b[]           ← B2B HSN lines
      └─ hsn_b2c[]           ← B2C HSN lines
```

### `hsn_b2b[]` entry shape

```json
{
  "num": 1,
  "hsn_sc": "997119",         // HSN/SAC code
  "desc": "Other financial services...",
  "uqc": "NA",                // unit quantity code
  "qty": 0,
  "txval": 2509902,
  "iamt": 318754.98,
  "camt": 66513.69,
  "samt": 66513.69,
  "rt": 18                    // GST rate %
}
```

---

## GSTR-3B Summary

**WhiteBooks path:** `GET /gstr3b/retsum`  
**Query params:** `gstin`, `retperiod` (MMYYYY), `email` (ASP developer email — required)  
**Note:** param key is `retperiod` NOT `rtnprd` (unlike 2B); `email` is mandatory.

### Nesting

```
raw
└─ data    ← the full 3B object lives directly here (single .data, no double-nesting)
   ├─ gstin
   ├─ ret_period
   ├─ sup_details
   ├─ inter_sup
   ├─ itc_elg
   ├─ intr_ltfee
   └─ tx_pmt
```

### Key sections

```json
{
  "gstin": "06AAJCV6335K1ZX",
  "ret_period": "122025",

  "sup_details": {
    "osup_det": { "txval": 1713587, "iamt": 236227.86, "camt": 36108.9, "samt": 36108.9, "csamt": 0 },
    "osup_zero": { "txval": 0, "iamt": 0 },
    "osup_nil_exmp": { "txval": 0 },
    "isup_rev": { "txval": 0 },
    "osup_nongst": { "txval": 0 }
  },

  "itc_elg": {
    "itc_avl": [
      { "ty": "IMPG",  "iamt": 0, "camt": 0, "samt": 0, "csamt": 0 },
      { "ty": "ISRC",  "iamt": 0, "camt": 0, "samt": 0, "csamt": 0 },
      { "ty": "OTH",   "iamt": 9580.83, "camt": 4120.82, "samt": 4120.82, "csamt": 0 },
      { "ty": "ISD",   "iamt": 0, "camt": 0, "samt": 0, "csamt": 0 },
      { "ty": "IMPS",  "iamt": 0, "camt": 0, "samt": 0, "csamt": 0 }
    ],
    "itc_rev": [
      { "ty": "RUL", "iamt": 0, "camt": 0, "samt": 0, "csamt": 0 },
      { "ty": "OTH", "iamt": 0, "camt": 0, "samt": 0, "csamt": 0 }
    ],
    "itc_net": { "iamt": 9580.83, "camt": 4120.82, "samt": 4120.82, "csamt": 0 },
    "itc_inelg": [
      { "ty": "RUL", "iamt": 0 },
      { "ty": "OTH", "iamt": 0 }
    ]
  },

  "intr_ltfee": {
    "intr_details": { "iamt": 0, "camt": 0, "samt": 0, "csamt": 0 },
    "ltfee_details": { "iamt": 0, "camt": 0, "samt": 0, "csamt": 0 }
  }
}
```

**ITC type codes:**
| Code | Meaning |
|------|---------|
| `IMPG` | Import of goods |
| `ISRC` | Inward supplies from ISD |
| `OTH` | All other eligible ITC (most common) |
| `ISD` | Input Service Distributor |
| `IMPS` | Import of services |
| `RUL` | Rule 42/43 reversal |

---

## Param Key Quick Reference (READS)

| Return | Path | Period param | Extra required |
|--------|------|-------------|----------------|
| GSTR-2B | `/gstr2b/all` | `rtnprd` | `filenum` |
| GSTR-2A | `/gstr2a/b2b` | `retperiod` | — |
| GSTR-1 | `/gstr1/b2b` | `retperiod` | — |
| GSTR-1 HSN | `/gstr1/hsnsum` | `retperiod` | — |
| GSTR-3B | `/gstr3b/retsum` | `retperiod` | `email` (ASP dev email) |

---

# GSTR-1 WRITE Flow (filing on behalf of customers)

The safe-test loop. **`retsave` is a draft — nothing is filed until `retfile`.**

```
PUT  /gstr1/retsave  → save invoices as DRAFT (validated, not filed)
GET  /gstr1/retsum   → recompute the summary + chksum after save
GET  /gstr/retstatus → async GSTN processing result + error_report (per-invoice errors)
POST /gstr1/reset    → WIPE the draft clean (full reversibility before file)
POST /gstr1/retfile  → FILE (permanent, requires chksum + PAN — CA/customer-confirmed ONLY)
```

**Safety tiers:**
| Tier | Mechanism | Risk |
|------|-----------|------|
| Sandbox | WhiteBooks sandbox keys + GSTN test GSTIN (OTP 575757) | Zero — throwaway |
| Validate-only | `GET /gstr1/validatehsnsum` | Zero — no write |
| Draft + inspect + wipe | `retsave` → `retstatus` → `reset` | Zero — reversible until file |
| Commit | `retfile` (needs PAN + chksum) | PERMANENT |

## `PUT /gstr1/retsave`

**Query:** `email`  
**Headers:** `gstin`, `ret_period` (MMYYYY), `gst_username`, `state_cd`, `ip_address`, `txn`, `client_id`, `client_secret`  
**Body:** full GSTR-1 object. Top-level keys:

```json
{
  "gstin": "27AHQPA7588L1ZJ",
  "fp": "122016",            // filing period (body) — distinct from ret_period (header)
  "gt": 3782969.01,          // gross turnover
  "cur_gt": 3782969.01,      // current-period gross turnover
  "b2b": [ ... ],            // ← symmetric with /gstr1/b2b READ shape (see above)
  "b2ba": [ ... ],           // B2B amendments (adds oinum/oidt = original inv ref)
  "b2cl": [ ... ],           // B2C large (inter-state > threshold)
  "b2cla": [ ... ],
  "cdnr": [ ... ],           // credit/debit notes (registered)
  "cdnra": [ ... ],
  "b2cs": [ ... ],           // B2C small (rate-wise summary, not invoice-wise)
  "b2csa": [ ... ],
  "exp": [ ... ],            // exports
  "expa": [ ... ],
  "hsn": { "data": [ ... ] },// NOTE: write key is hsn.data[]; READ returns hsn.hsn_b2b[]
  "nil": { "inv": [ ... ] }, // nil/exempt/non-GST
  "txpd": [ ... ],           // tax paid on advances adjusted
  "txpda": [ ... ],
  "at": [ ... ],             // advances received
  "ata": [ ... ],
  "doc_issue": { "doc_det": [ ... ] },  // documents issued
  "cdnur": [ ... ],          // credit/debit notes (unregistered)
  "cdnura": [ ... ]
}
```

### `b2b[]` save entry (symmetric with read, plus write-only fields)

```json
{
  "ctin": "01AABCE2207R1Z5",        // buyer GSTIN
  "inv": [
    {
      "inum": "S008400",
      "idt": "24-11-2016",          // DD-MM-YYYY
      "val": 729248.16,
      "pos": "06",
      "rchrg": "N",
      "inv_typ": "R",
      "etin": "01AABCE5507R1C4",    // e-commerce GSTIN (write-only; optional)
      "diff_percent": 0.65,          // differential % for rate-revision cases (optional)
      "itms": [
        {
          "num": 1,
          "itm_det": {
            "rt": 5,                 // rate %
            "txval": 10000,
            "iamt": 325,             // inter-state → iamt; intra-state → camt + samt
            "csamt": 500             // cess
          }
        }
      ]
    }
  ]
}
```

Amendment sections (`*a`) add the **original** invoice reference: `oinum` + `oidt` (or `ont_num`/`ont_dt` for notes, `omon` for the original month on summary sections).

## `POST /gstr1/reset` — wipe the draft

**Query:** `email` · **Headers:** full auth set  
**Body:** `{ "gstin": "...", "ret_period": "072017" }`  
Clears all saved (unfiled) data for the period. This is the cleanup/undo for any test save.

## `POST /gstr1/retfile` — file (irreversible)

**Query:** `email`, **`pan`** (extra vs save) · **Headers:** full auth set  
**Body:** requires `chksum` + `sec_sum[]` (per-section checksums computed from the saved data) + `newSumFlag`. The chksum is GSTN's integrity gate — you get it from `/gstr1/retsum` after saving. The `retevcfile` variant additionally needs `evcotp` (EVC OTP).

**Reakon never calls retfile in testing** — filing is a deliberate, confirmed action.

## Still to capture
- `GET /gstr/retstatus` response shape (how the async `error_report` / reference_id comes back after `retsave`)
- `GET /gstr/rettrack` shape
- Exact `retsave` success response (whether it returns a reference_id to poll, or is synchronous)
