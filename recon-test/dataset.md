# Reconciliation test dataset — 39 cases

Generate each image, forward it on WhatsApp, then run `pnpm gst-reconcile`. Each should land in its **Expected** state. Test period **Apr 2025** (your buyer GSTIN: 06AAJCV6335K1ZX). The 2B/2A "portal reflection" is seeded for you.


## A · Matching cascade

### M01-matched-exact
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Tier 1 EXACT — normalized GSTIN==ctin, normInum equal, dateKey equal, taxable within tolerance.

**Invoice content** — Tata Steel Ltd · GSTIN 27AAACT2727Q1ZW · Inv `TS/2025/4471` · 2025-04-08 · taxable ₹1,00,000.00 · IGST 18,000.00 · total ₹1,18,000.00 · tax_invoice

**Image prompt:**
```
Photorealistic clean digital A4 Indian GST tax invoice, white background, crisp 300dpi, deep-blue header. Header: 'TATA STEEL LTD', address 'Bombay House, 24 Homi Mody Street, Mumbai 400001', 'GSTIN: 27AAACT2727Q1ZW · State: Maharashtra (27)'. Title block right: 'TAX INVOICE', 'Invoice No: TS/2025/4471', 'Date: 08-Apr-2025', 'Place of Supply: Haryana (06)'. Billed To: 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, Plot 14, Sector 44, Gurugram, Haryana 122003, GSTIN: 06AAJCV6335K1ZX'. One line item row: 'TMT Steel Bars (Fe 500D) — 12mm x 12m', HSN 7214, Qty 50, Rate 2,000.00, Taxable 1,00,000.00. Totals box: Taxable Value 1,00,000.00; IGST @ 18% 18,000.00; Total 1,18,000.00. Amount in words: 'One Lakh Eighteen Thousand Rupees Only'. Footer: 'Inter-state supply — IGST applicable. Computer-generated invoice.' Authorised Signatory line.
```
**Portal (seeded):** 2b TS/2025/4471 ₹1,00,000.00 — none — identical to bill; canonical exact match
> Baseline. GSTIN, normInum('TS20254471'), dateKey 20250408, taxable 100000 all align exactly.

### M02-fuzzy-inum-separator-drift
**Expected:** `matched_fuzzy` · itc: `claimable_pending_connector`  
**Validates:** Tier 2 FUZZY — same GSTIN, inum normInum-equal after stripping separators (slashes/spaces), date+value align. score=inumHit(1)*2=2 -> matched_fuzzy.

**Invoice content** — BVM Infotech Pvt Ltd · GSTIN 27AAFCB2299M1Z0 · Inv `BVM/26-27/471` · 2025-04-10 · taxable ₹80,000.00 · IGST 14,400.00 · total ₹94,400.00 · tax_invoice

**Image prompt:**
```
Photorealistic clean digital Indian GST tax invoice. Vendor 'BVM INFOTECH PVT LTD', '12 IT Park, Hinjewadi, Pune 411057', 'GSTIN: 27AAFCB2299M1Z0 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No printed exactly as 'BVM/26-27/471' (with slashes and hyphen). Date '10-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Annual software maintenance (AMC) — ERP module', SAC 998313, Qty 1, Taxable 80,000.00. IGST @ 18% 14,400.00. Total 94,400.00. Words 'Ninety Four Thousand Four Hundred Rupees Only'.
```
**Portal (seeded):** 2b BVM2627471 ₹80,000.00 — inum seeded 'BVM2627471' (no separators) vs bill 'BVM/26-27/471' — both normInum to 'BVM2627471'
> normInum collapses both to BVM2627471 -> inumHit=1 -> score 2 -> matched_fuzzy (value+date also align).

### M03-fuzzy-inum-prefix-leadingzero-drift
**Expected:** `matched_fuzzy` · itc: `claimable_pending_connector`  
**Validates:** Tier 2 FUZZY — leading-zero / prefix drift in invoice number; normInum still equal. Strong fuzzy.

**Invoice content** — Staples India Pvt Ltd · GSTIN 27AAACS2244R1Z8 · Inv `STP/26/01180` · 2025-04-12 · taxable ₹30,000.00 · IGST 5,400.00 · total ₹35,400.00 · tax_invoice

**Image prompt:**
```
Photorealistic clean digital Indian GST tax invoice. Vendor 'STAPLES INDIA PVT LTD', 'MIDC, Andheri East, Mumbai 400093', 'GSTIN: 27AAACS2244R1Z8 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No printed as 'STP/26/01180' (note leading zero in 01180). Date '12-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Office stationery & supplies (bulk carton)', HSN 4820, Taxable 30,000.00. IGST @ 18% 5,400.00. Total 35,400.00.
```
**Portal (seeded):** 2b STP261180 ₹30,000.00 — inum seeded 'STP261180' (no leading zero) vs bill 'STP/26/01180' — normInum bill='STP2601180', portal='STP261180' DIFFER, so inumHit via normInum fails BUT digitTail last6 bill='601180' portal='261180' DIFFER too
> IMPORTANT correction: normInum('STP/26/01180')='STP2601180' vs 'STP261180' are NOT equal (leading zero changes it), and digit tails differ. To keep this a deterministic matched_fuzzy the portal MUST normInum-equal. CORRECTED portal inum below in 'inum_corrected'. [NOTE: normInum does NOT equalise 'STP/26/01180' vs 'STP261180' (leading-zero/prefix drift) — this resolves via the value+date branch, not invoice-number. Deterministic matcher handles separator drift only; prefix/leading-zero drift falls to the AI tier.]

### M04-fuzzy-digit-tail
**Expected:** `matched_fuzzy` · itc: `claimable_pending_connector`  
**Validates:** Tier 2 FUZZY digit-tail — inum mostly garbled by OCR but last 6 digits equal (tail=0.8 -> 1.6) PLUS value-close(+1)=2.6 >=2 -> matched_fuzzy.

**Invoice content** — Amazon Web Services India Pvt Ltd · GSTIN 27AABCA9911P1Z5 · Inv `AW5/1N/2025/770593` · 2025-04-15 · taxable ₹90,000.00 · IGST 16,200.00 · total ₹1,06,200.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice, slightly imperfect digital print so OCR garbles a couple of glyphs: Vendor 'AMAZON WEB SERVICES INDIA PVT LTD', 'Bandra Kurla Complex, Mumbai 400051', 'GSTIN: 27AABCA9911P1Z5 · State: Maharashtra (27)'. Title 'TAX INVOICE'. The invoice number renders ambiguously as 'AWS/IN/2025/770593' where the 'S' looks like '5' and 'I' like '1' (so OCR may read 'AW5/1N/2025/770593'); show it slightly smudged. Date '15-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Cloud computing services (EC2, S3, RDS)', SAC 998315, Taxable 90,000.00. IGST @ 18% 16,200.00. Total 1,06,200.00.
```
**Portal (seeded):** 2b AWS/IN/2025/770593 ₹90,000.00 — bill inum OCR-garbled to 'AW5/1N/2025/770593' (digits 20257705 93 -> last6 '770593'); portal 'AWS/IN/2025/770593' digits last6 '770593' EQUAL -> digitTail hit 0.8
> normInum differs (AW51N... vs AWSIN...), so inumHit via norm/substring fails; digitTail last6 both '770593' -> 0.8*2=1.6, value-close +1 = 2.6 >=2 -> matched_fuzzy.

### M05-fuzzy-value-plus-date-blank-inum
**Expected:** `matched_fuzzy` · itc: `claimable_pending_connector`  
**Validates:** Tier 2 FUZZY value+date — invoice number unreadable/blank (inumHit=0). score=valHit(1)+dateHit(0.5)=1.5 (<2) BUT strong branch (valueClose && date<=5d) fires -> matched_fuzzy.

**Invoice content** — Office Mart Supplies Pvt Ltd · GSTIN 27AAACO7788Q1Z1 · Inv `—` · 2025-04-18 · taxable ₹12,000.00 · IGST 2,160.00 · total ₹14,160.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice where the invoice-number field is physically obscured (a coffee-ring stain and torn corner sit exactly over the 'Invoice No' value so it is unreadable/blank to OCR). Vendor 'OFFICE MART SUPPLIES PVT LTD', 'Sakinaka, Andheri East, Mumbai 400072', 'GSTIN: 27AAACO7788Q1Z1 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Date clearly legible '18-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Ergonomic office chairs (x4)', HSN 9401, Qty 4, Rate 3,000.00, Taxable 12,000.00. IGST @ 18% 2,160.00. Total 14,160.00. The whole sheet sits flat on a desk; only the invoice-number is blocked.
```
**Portal (seeded):** 2b OM/2025/3390 ₹12,000.00 — bill inum blank/null; portal inum present 'OM/2025/3390'. Match carried entirely by value-close (12000==12000) + date<=5d (same date).
> inumHit 0 (bill blank). score=valHit 1 + dateHit 0.5 =1.5. best!=null; strong branch valueClose && date<=5d TRUE -> matched_fuzzy.

### M06-fuzzy-month-end-date-drift
**Expected:** `matched_fuzzy` · itc: `claimable_pending_connector`  
**Validates:** Tier 2 FUZZY — invoice-date drift of 1-2 days across month boundary; inum normInum-equal gives score 2 regardless, value aligns -> matched_fuzzy.

**Invoice content** — Croma — Infiniti Retail Ltd · GSTIN 29AABCI9012C1Z8 · Inv `CR/BLR/9921` · 2025-04-30 · taxable ₹42,000.00 · IGST 7,560.00 · total ₹49,560.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice. Vendor 'CROMA — INFINITI RETAIL LTD', '100ft Road, Indiranagar, Bengaluru 560038', 'GSTIN: 29AABCI9012C1Z8 · State: Karnataka (29)'. Title 'TAX INVOICE'. Invoice No 'CR/BLR/9921'. Invoice Date '30-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Samsung 55-inch QLED 4K Smart TV', HSN 8528, Taxable 42,000.00. IGST @ 18% 7,560.00. Total 49,560.00.
```
**Portal (seeded):** 2b CR/BLR/9921 ₹42,000.00 — date seeded 01-05-2025 vs bill 30-04-2025 (1-day month-end drift). Still filed in 042025 period. daysApart=1 (<=5).
> inumHit=1 (norm 'CRBLR9921' both) -> score 2 -> matched_fuzzy even though dateKey differs by 1 day across the month boundary. Confirms dateKey parsing + daysApart tolerance.

### M07-matched-ai-deterministic-fails-confident
**Expected:** `matched_ai` · itc: `claimable_pending_connector`  
**Validates:** Tier 3 AI — deterministic exact+fuzzy both miss (inum format totally different AND value off >1% so no value-close), but same vendor + same date + near value -> AI returns matched -> matched_ai.

**Invoice content** — Reliance Digital Retail Ltd · GSTIN 27AABCR1234K1Z9 · Inv `Cash Memo 44120 dated 22 April` · 2025-04-22 · taxable ₹60,000.00 · IGST 10,800.00 · total ₹70,800.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST retail tax invoice / cash memo from a big-box electronics store. Vendor 'RELIANCE DIGITAL RETAIL LTD', 'Court House, Lokmanya Tilak Marg, Mumbai 400002', 'GSTIN: 27AABCR1234K1Z9 · State: Maharashtra (27)'. The document labels its number unusually as 'Cash Memo No: 44120' and 'Bill Dt: 22/04/2025' (NOT a clean 'Invoice No' — so deterministic inum normalization will look unlike the portal's 'RD/26/44120'). Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Dell Latitude 5440 Business Laptop', HSN 8471, Taxable 60,000.00. IGST @ 18% 10,800.00. Total 70,800.00.
```
**Portal (seeded):** 2b RD/26/44120 ₹61,000.00 — txval seeded 61000 vs bill 60000 (1.67% > 1% so NOT value-close, blocks fuzzy value path). inum portal 'RD/26/44120' vs bill garbled 'Cash Memo 44120 dated 22 April' (normInum has no overlap; digitTail bill last6 '442025' vs portal '2644120' differ). Same date. AI sees same vendor + same date + ~same amount + shared digits 44120 -> matched.
> Fuzzy can't fire: inumHit 0, valHit 0 (1.67% off), so best score = dateHit 0.5 only -> not strong. net non-empty (same vendor) -> AI -> matched_ai. Confirms AI rescues a deterministic miss.

### M08-matched-ai-gstin-misextracted-1char
**Expected:** `matched_ai` · itc: `claimable_pending_connector`  
**Validates:** Tier 3 AI value-near net — bill GSTIN mis-extracted by 1 char so no same-vendor candidate; value-near-across-vendors net (value-close, date<=31d) surfaces the real 2B row -> AI matched -> matched_ai.

**Invoice content** — Larsen & Toubro Ltd · GSTIN 27AAACL5151L1ZD · Inv `LT/INFRA/2025/660` · 2025-04-20 · taxable ₹2,00,000.00 · IGST 36,000.00 · total ₹2,36,000.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice, large infrastructure supplier. Vendor 'LARSEN & TOUBRO LTD', 'L&T House, Ballard Estate, Mumbai 400001', GSTIN printed as '27AAACL5151L1ZD' but with one character rendered ambiguously (the final 'D' overlaps a staple hole so OCR reads it as '0' / drops it). Title 'TAX INVOICE'. Invoice No 'LT/INFRA/2025/660'. Date '20-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Industrial control panel — supply & commissioning', HSN 8537, Taxable 2,00,000.00. IGST @ 18% 36,000.00. Total 2,36,000.00.
```
**Portal (seeded):** 2b LT/INFRA/2025/660 ₹2,00,000.00 — bill vendor_gstin mis-extracted to '27AAACL5151L1Z0' (final char wrong) so normGstin(bill) != ctin -> sameVendor empty. Portal ctin correct '27AAACL5151L1ZD'. valueNear net: txval 200000==bill 200000 (value-close) AND date within 31d -> candidate enters net -> AI matches on identical inum+value+date.
> sameVendor=[] because GSTIN differs by 1 char. valueNear picks the L&T 2B row (other-vendor branch, value-close, date<=31d). net non-empty -> AI matched_ai. The bill's stored vendor_gstin must be a 1-char-off but still itc-claimable (valid format) value e.g. 27AAACL5151L1Z0 so itc_scenario stays claimable_pending_connector.

### M09-value-mismatch-supplier-under-reported
**Expected:** `value_mismatch` · itc: `claimable_pending_connector`  
**Validates:** value_mismatch — same GSTIN + same inum (normInum equal -> inumHit 1 -> score>=2 strong) but taxable differs beyond rounding (supplier under-reported). settle to value_mismatch.

**Invoice content** — Pidilite Industries Ltd · GSTIN 27AAACP1234F1Z6 · Inv `PID/2025/5520` · 2025-04-14 · taxable ₹50,000.00 · IGST 9,000.00 · total ₹59,000.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice. Vendor 'PIDILITE INDUSTRIES LTD', 'Ramkrishna Mandir Road, Andheri East, Mumbai 400059', 'GSTIN: 27AAACP1234F1Z6 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No 'PID/2025/5520'. Date '14-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Industrial adhesives & sealants (bulk)', HSN 3506, Taxable 50,000.00. IGST @ 18% 9,000.00. Total 59,000.00. The bill clearly shows the FULL 50,000 taxable (the buyer's copy is correct; the supplier under-reported on the portal).
```
**Portal (seeded):** 2b PID/2025/5520 ₹45,000.00 — txval seeded 45000 vs bill 50000 (11% under-report). inum + date identical -> inumHit 1 -> strong fuzzy, but NOT value-close -> value_mismatch.
> score=inumHit 1*2=2 -> strong; valueClose(45000,50000)=false -> returns value_mismatch (the flag-but-still-a-match state). This is the supplier-under-reporting bucket.

### M10-tolerance-boundary-rounding
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Tolerance boundary — taxable off by < 1% (rounding) MUST still satisfy valueClose -> matched (exact if inum+date also align).

**Invoice content** — Asian Paints Ltd · GSTIN 27AAACA5678H1Z3 · Inv `AP/2025/3012` · 2025-04-16 · taxable ₹75,000.00 · IGST 13,500.00 · total ₹88,500.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice. Vendor 'ASIAN PAINTS LTD', 'Shantinagar, Santacruz East, Mumbai 400055', 'GSTIN: 27AAACA5678H1Z3 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No 'AP/2025/3012'. Date '16-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Premium emulsion paint (20L drums x 10)', HSN 3209, Qty 10, Rate 7,500.00, Taxable 75,000.00. IGST @ 18% 13,500.00. Total 88,500.00.
```
**Portal (seeded):** 2b AP/2025/3012 ₹75,400.00 — txval seeded 75400 vs bill 75000 — diff 400 = 0.53% of 75400 (< 1% tolerance, and > the flat ₹1 floor uses 1% here) -> valueClose TRUE. Tests the rounding boundary stays a MATCH.
> valueClose threshold = max(1, 1% of max(75000,75400)=754) = 754; |400|<=754 TRUE. inum+date equal -> matched_exact. Proves sub-1% drift does NOT demote to value_mismatch.

### M11-missing-in-2b-vendor-filed-nothing
**Expected:** `missing_in_2b` · itc: `claimable_pending_connector`  
**Validates:** missing_in_2b (auto, no AI) — vendor has ZERO candidates anywhere and value-near net is empty -> auto missing_in_2b without an AI call.

**Invoice content** — Shree Ganesh Traders · GSTIN 06AALFS9988K1Z9 · Inv `SGT/2025/118` · 2025-04-09 · taxable ₹31,500.00 · CGST 2,835.00 + SGST 2,835.00 · total ₹37,170.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice from a local Haryana wholesaler. Vendor 'SHREE GANESH TRADERS', 'Old Industrial Area, Faridabad, Haryana 121001', 'GSTIN: 06AALFS9988K1Z9 · State: Haryana (06)'. Title 'TAX INVOICE'. Invoice No 'SGT/2025/118'. Date '09-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Packaging cartons & corrugated boxes', HSN 4819, Taxable 31,500.00. CGST @ 9% 2,835.00; SGST @ 9% 2,835.00. Total 37,170.00. Show intra-state CGST+SGST split clearly.
```
**Portal:** *nothing seeded (this is the point)*
> Nothing seeded for this vendor and NO 2B/2A row anywhere has a value near 33333.34 within 31d. sameVendor=[] and valueNear=[] -> net empty -> auto missing_in_2b (NO AI call). This is at-risk money, vendor filed nothing. (Unique taxable amount prevents accidental value-near collision with other cases.) [FIX: taxable 31500 so no value-near collision with G04's 33333 → auto missing_in_2b, no AI call]

### M12-missing-in-2b-vendor-filed-others-not-this
**Expected:** `missing_in_2b` · itc: `claimable_pending_connector`  
**Validates:** missing_in_2b via AI no_match — same vendor HAS other invoices in 2B (net non-empty) but not THIS one; AI returns no_match -> auto missing_in_2b (at-risk, NOT review).

**Invoice content** — Bharat Electronics Components · GSTIN 27AABCB7654E1Z2 · Inv `BEC/2025/909` · 2025-04-21 · taxable ₹64,000.00 · IGST 11,520.00 · total ₹75,520.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice. Vendor 'BHARAT ELECTRONICS COMPONENTS', 'Electronic City Phase 1, Bengaluru office at Mumbai branch, MIDC Andheri, Mumbai 400093', 'GSTIN: 27AABCB7654E1Z2 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No 'BEC/2025/909'. Date '21-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Electronic relays & connectors (assorted)', HSN 8536, Taxable 64,000.00. IGST @ 18% 11,520.00. Total 75,520.00.
```
**Portal (seeded):** 2b BEC/2025/512 ₹28,000.00 — Seed a DIFFERENT invoice from the SAME vendor (BEC/2025/512, ₹28000, 05-Apr) so sameVendor net is non-empty, but it is clearly NOT the bill (BEC/2025/909, ₹64000, 21-Apr). inum differs, value far off (not value-close), date 16 days apart. AI must say no_match.
> sameVendor=[BEC/2025/512] non-empty -> net non-empty -> AI runs. inumHit 0, valHit 0, dateHit 0 (16d>5) -> fuzzy best score 0 -> AI. AI sees a same-vendor candidate but wrong inum/value/date -> no_match -> missing_in_2b (auto at-risk, the spec's 'AT-RISK, auto, NOT review').

### M13-needs-review-genuinely-ambiguous
**Expected:** `needs_review` · itc: `claimable_pending_connector`  
**Validates:** needs_review — the ONLY human path. AI returns 'unsure': a plausible same-vendor candidate, value near-but-not-within-tolerance, inum ambiguous/partial, dates a few days apart but >5d.

**Invoice content** — Mehta & Associates · GSTIN 27AALFM7788K1ZR · Inv `MA/26-27/014` · 2025-04-03 · taxable ₹50,000.00 · IGST 9,000.00 · total ₹59,000.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice from a law firm, slightly faint laser print so a few characters are uncertain. Vendor 'MEHTA & ASSOCIATES', '402 Nariman Point, Mumbai 400021', 'GSTIN: 27AALFM7788K1ZR · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No printed faintly as 'MA/26-27/014' but the last digits are smudged so they could read '014' or '04'. Date '03-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Legal advisory & consultation services', SAC 998213, Taxable 50,000.00. IGST @ 18% 9,000.00. Total 59,000.00.
```
**Portal (seeded):** 2b MA/26-27/041 ₹48,000.00 — Deliberately ambiguous: portal inum 'MA/26-27/041' vs bill 'MA/26-27/014' (digits transposed 041 vs 014 -> normInum 'MA2627041' vs 'MA2627014' differ; digitTail last6 '262741' vs '262714' differ; substring no). txval 48000 vs 50000 (4% off -> NOT value-close). date 12-Apr vs 03-Apr = 9 days (>5). So fuzzy yields best score 0; AI sees a same-vendor candidate that is close-ish but nothing lines up cleanly -> unsure -> needs_review.
> This is the single genuine human-review case. Same vendor, transposed invoice digits, ~4% value gap, 9-day date gap: a human must decide. Confirms 'unsure' is the only path to needs_review.

### M14-duplicate-same-bill-twice
**Expected:** `duplicate` · itc: `duplicate`  
**Validates:** duplicate — itc_scenario=='duplicate' short-circuits the whole cascade (first line of reconcileBill) -> state duplicate regardless of candidates.

**Invoice content** — Reliance Digital Retail Ltd · GSTIN 27AABCR1234K1Z9 · Inv `RD/26/44120` · 2025-04-22 · taxable ₹60,000.00 · IGST 10,800.00 · total ₹70,800.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice — an EXACT second copy (re-forwarded) of the Reliance Digital laptop bill. Vendor 'RELIANCE DIGITAL RETAIL LTD', 'Court House, Lokmanya Tilak Marg, Mumbai 400002', 'GSTIN: 27AABCR1234K1Z9 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No 'RD/26/44120'. Date '22-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Dell Latitude 5440 Business Laptop', HSN 8471, Taxable 60,000.00. IGST @ 18% 10,800.00. Total 70,800.00. Visually identical to M07's underlying invoice — this is a duplicate forward.
```
**Portal:** *nothing seeded (this is the point)*
> No NEW portal seed (this duplicates an existing bill). The duplicate is detected at extraction time (isDuplicate -> itc_scenario 'duplicate'); reconcileBill returns 'duplicate' on the very first guard before any candidate logic. Note: this shares inum 'RD/26/44120' with M07's PORTAL row by design (it IS the same real invoice) — the duplicate bill never matches because the cascade exits early, so no collision problem.

### M15-unbooked-2b-invoice-no-bill
**Expected:** `unbooked` · itc: `n/a (no bill — 2B-side finding)`  
**Validates:** unbooked (reverse pass) — a 2B invoice that no bill ever matches, imsStatus not rejected -> emitted as unbooked finding (bill_id null).

**Invoice content** — Hindustan Unilever Ltd · GSTIN 27AAACH9012K1Z4 · Inv `HUL/2025/7781` · 2025-04-11 · taxable ₹1,20,000.00 · IGST 21,600.00 · total ₹1,41,600.00 · none

**Image prompt:**
```
NO IMAGE — this case is a GSTR-2B-only invoice with no corresponding purchase bill uploaded. (Nothing for the user to forward on WhatsApp; it is a supplier-filed invoice the buyer never booked. Skip image generation.)
```
**Portal (seeded):** 2b HUL/2025/7781 ₹1,20,000.00 — Seed-only, NO matching bill. After all bills run, this candidate is never _matched and is not rejected -> reverse pass emits unbooked. Unique value 120000 so no stray bill value-matches it.
> Validates the reverse pass. No document_extractions row for this. imsStatus must NOT be 'rejected' (rejected 2B rows are skipped in the reverse pass). Counts toward summary.unbooked.

### M16-ims-rejected
**Expected:** `ims_rejected` · itc: `claimable_pending_connector`  
**Validates:** ims_rejected — bill matches a 2B candidate whose imsStatus=='rejected'; settle() overrides the matched state to ims_rejected.

**Invoice content** — Maruti Suzuki Genuine Parts · GSTIN 06AAACM5151P1Z7 · Inv `MSP/2025/220` · 2025-04-17 · taxable ₹40,000.00 · CGST 3,600.00 + SGST 3,600.00 · total ₹47,200.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice for auto SPARE PARTS (not a vehicle). Vendor 'MARUTI SUZUKI GENUINE PARTS', 'Sector 18, IMT Manesar, Gurugram, Haryana 122051', 'GSTIN: 06AAACM5151P1Z7 · State: Haryana (06)'. Title 'TAX INVOICE'. Invoice No 'MSP/2025/220'. Date '17-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Genuine spare parts — air & oil filters (bulk, for resale)', HSN 8708, Taxable 40,000.00. CGST @ 9% 3,600.00; SGST @ 9% 3,600.00. Total 47,200.00. Intra-state split shown.
```
**Portal (seeded):** 2b MSP/2025/220 ₹40,000.00 — Identical match values BUT imsStatus='rejected'. Bill matches it (would be matched_exact) -> settle() sees imsStatus rejected -> returns ims_rejected instead.
> Confirms the IMS-rejection override in settle(). The match is otherwise exact (GSTIN+inum+date+value). Lands in the 'attention' bucket. HSN 8708 (parts) chosen so itc_scenario is claimable, isolating the IMS dimension.

### M17-2a-open-period-match
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** 2A candidate (open period, no 2B yet) — from2a parses gstr2a_snapshots; bill matches a 2A invoice in 052025 -> matched_exact with match_source='2a'.

**Invoice content** — Godrej & Boyce Mfg Co Ltd · GSTIN 27AAACG3344J1Z5 · Inv `GB/2025/6610` · 2025-05-06 · taxable ₹55,000.00 · IGST 9,900.00 · total ₹64,900.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice. Vendor 'GODREJ & BOYCE MFG CO LTD', 'Pirojshanagar, Vikhroli, Mumbai 400079', 'GSTIN: 27AAACG3344J1Z5 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No 'GB/2025/6610'. Date '06-May-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Steel storage cabinets & lockers (office)', HSN 9403, Taxable 55,000.00. IGST @ 18% 9,900.00. Total 64,900.00.
```
**Portal (seeded):** 2a GB/2025/6610 ₹NaN — none. Seed in gstr2a_snapshots raw_payload as {data:{b2b:[{ctin:'27AAACG3344J1Z5', inv:[{inum:'GB/2025/6610', idt:'06-05-2025', itms:[{itm_det:{txval:55000,iamt:9900,camt:0,samt:0,csamt:0}}]}]}]}}. NO 2B for 052025.
> Validates the 2A branch + open-period handling. from2a sums itm_det txval/iamt -> taxable 55000, tax 9900. GSTIN+normInum('GB20256610')+dateKey 20250506+value all align -> matched_exact, match_source '2a'. Period 052025 deliberately has 2B absent.

### M18-two-invoices-same-vendor-same-day-disambiguation
**Expected:** `matched_exact (BOTH bills; two findings)` · itc: `claimable_pending_connector`  
**Validates:** Disambiguation — two bills from the SAME vendor on the SAME day must each match their OWN 2B candidate (by inum/value), and the _matched flag must prevent both binding to one row.

**Invoice content** — Berger Paints India Ltd · GSTIN 27AAACB2233G1Z1 · Inv `(two: BP/2025/501 and BP/2025/502)` · 2025-04-19 · taxable ₹0.00 · CGST 0.00 + SGST 0.00 · total ₹0.00 · tax_invoice (TWO bills — see subBills)

**Image prompt:**
```
Generate TWO separate photorealistic Indian GST tax invoices from the same vendor 'BERGER PAINTS INDIA LTD', 'Berger House, Mumbai 400063', 'GSTIN: 27AAACB2233G1Z1 · State: Maharashtra (27)', both dated '19-Apr-2025', both Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX', Place of Supply 'Haryana (06)'. INVOICE A: No 'BP/2025/501', line 'Wood primer (20L)', HSN 3208, Taxable 20,000.00, IGST @ 18% 3,600.00, Total 23,600.00. INVOICE B: No 'BP/2025/502', line 'Exterior emulsion (20L x 5)', HSN 3209, Taxable 35,000.00, IGST @ 18% 6,300.00, Total 41,300.00. Two distinct documents.
```
**Portal (seeded):** 2 rows
> Two document_extractions rows. Bill-501 exact-matches row-501 (inum+date+value), settle sets _matched. Bill-502 then only sees row-502 in sameVendor (row-501 filtered out by !c._matched) -> exact-matches row-502. BOTH -> matched_exact. Tests that same-day same-vendor doesn't cross-bind.

## B · Legal / ITC (17(5), RCM, composition)

### L01-blocked-food-restaurant
**Expected:** `matched_exact` · itc: `blocked`  
**Validates:** 17(5)(b)(i) food/restaurant — classifyItc LLM blocks on restaurant vendor/SAC 9963. itc_scenario='blocked', category food_beverage. Still reconciles against 2B.

**Invoice content** — Bukhara Restaurant (ITC Maurya) · GSTIN 06AAHFB7711L1ZP · Inv `BUK/2025/3380` · 2025-04-05 · taxable ₹18,000.00 · CGST 450.00 + SGST 450.00 · total ₹18,900.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian restaurant GST tax invoice. Vendor 'BUKHARA RESTAURANT (ITC MAURYA)', 'Sardar Patel Marg, Diplomatic Enclave — billing branch Gurugram, Haryana 122002', 'GSTIN: 06AAHFB7711L1ZP · State: Haryana (06)'. Title 'TAX INVOICE'. Invoice No 'BUK/2025/3380'. Date '05-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Restaurant — Food & Beverages (corporate dinner, dine-in)', SAC 996331, Taxable 18,000.00. CGST @ 2.5% 450.00; SGST @ 2.5% 450.00. Total 18,900.00. Make it visually a restaurant bill (food items listed, GST 5%).
```
**Portal (seeded):** 2b BUK/2025/3380 ₹18,000.00 — none — clean exact match. The point is the ITC verdict (blocked), not the recon state.
> Reconcile state matched_exact (it IS in 2B); the legal layer separately marks itc_scenario 'blocked' (food_beverage). Both facts coexist: vendor filed it, but credit is legally blocked. SAC 996331 is under 9963 prefix.

### L02-blocked-motor-vehicle
**Expected:** `matched_exact` · itc: `blocked`  
**Validates:** 17(5)(a) motor vehicle — HSN 8703 passenger car blocks ITC. itc_scenario='blocked', category motor_vehicles.

**Invoice content** — Honda Cars India Ltd · GSTIN 06AAACH1100D1Z4 · Inv `HCI/2025/2231` · 2025-04-13 · taxable ₹7,16,102.00 · CGST 1,00,254.28 + SGST 1,00,254.28 · total ₹9,16,610.56 · tax_invoice

**Image prompt:**
```
Photorealistic Indian car-dealership GST tax invoice. Vendor 'HONDA CARS INDIA LTD', 'Plot 1, Sector 40, Gurugram, Haryana 122001', 'GSTIN: 06AAACH1100D1Z4 · State: Haryana (06)'. Title 'TAX INVOICE'. Invoice No 'HCI/2025/2231'. Date '13-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Honda City VX CVT (Petrol) — Motor Car', HSN 8703, Taxable 7,16,102.00. CGST @ 14% 1,00,254.28; SGST @ 14% 1,00,254.28. Total 9,16,610.56. Looks like a real vehicle sale invoice with chassis/engine no fields.
```
**Portal (seeded):** 2b HCI/2025/2231 ₹7,16,102.00 — none — exact match. Recon matched_exact; ITC verdict blocked (motor_vehicles, HSN 8703).
> matched_exact in recon; itc_scenario 'blocked' category motor_vehicles. HSN 8703 is the hard-block prefix. (Cess intentionally omitted; in production a car attracts compensation cess — noted but not required for this matcher test.)

### L03-blocked-beauty-wellness
**Expected:** `matched_exact` · itc: `blocked`  
**Validates:** 17(5)(b)(i) beauty/wellness — salon SAC 999721 blocks ITC. itc_scenario='blocked', category beauty_wellness.

**Invoice content** — Lakme Salon · GSTIN 06AAACL5566N1ZT · Inv `LK/2025/2231` · 2025-04-06 · taxable ₹8,000.00 · CGST 720.00 + SGST 720.00 · total ₹9,440.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian salon GST tax invoice. Vendor 'LAKME SALON', 'MG Road, Gurugram, Haryana 122002', 'GSTIN: 06AAACL5566N1ZT · State: Haryana (06)'. Title 'TAX INVOICE'. Invoice No 'LK/2025/2231'. Date '06-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Salon & grooming services (staff event)', SAC 999721, Taxable 8,000.00. CGST @ 9% 720.00; SGST @ 9% 720.00. Total 9,440.00. Salon-style receipt with service list (haircut, facial).
```
**Portal (seeded):** 2b LK/2025/2231 ₹8,000.00 — none — exact match. Recon matched_exact; ITC verdict blocked (beauty_wellness, SAC 999721).
> matched_exact recon; itc_scenario 'blocked' category beauty_wellness. SAC 999721 is a hard-block code.

### L04-reverse-charge-gta-legal
**Expected:** `matched_exact` · itc: `reverse_charge`  
**Validates:** reverse_charge — bill carries RCM flag (reverse_charge=true on the invoice, e.g. GTA / unregistered legal). classifyItc returns 'reverse_charge' BEFORE the 17(5) LLM check.

**Invoice content** — GoFreight Carriers (GTA) · GSTIN 24AAGCG3311L1Z9 · Inv `GF/2025/4412` · 2025-04-23 · taxable ₹50,000.00 · IGST 2,500.00 · total ₹50,000.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice from a goods-transport agency. Vendor 'GOFREIGHT CARRIERS (GTA)', 'Ring Road, Surat, Gujarat 395002', 'GSTIN: 24AAGCG3311L1Z9 · State: Gujarat (24)'. Title 'TAX INVOICE'. Invoice No 'GF/2025/4412'. Date '23-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Goods Transport Agency (GTA) services — road freight', SAC 996511, Taxable 50,000.00. A prominent stamped note: 'GST PAYABLE BY RECIPIENT UNDER REVERSE CHARGE (RCM) — Sec 9(3)'. IGST @ 5% 2,500.00 shown as 'payable by recipient'. Total (taxable) 50,000.00.
```
**Portal (seeded):** 2b GF/2025/4412 ₹50,000.00 — none — exact match (GTA invoices DO appear in 2B under RCM). Recon matched_exact; ITC verdict reverse_charge.
> reverse_charge flag short-circuits classifyItc before the 17(5) LLM call -> itc_scenario 'reverse_charge'. Recon still matches (RCM supplies show in 2B). For tax math the matcher only sums igst (2500) so bill.tax=2500=portal tax. [NOTE: RCM invoice — total_amount = taxable only (recipient pays the tax); the 2B still carries the IGST.]

### L05-invalid-gstin-malformed
**Expected:** `missing_in_2b` · itc: `invalid_gstin`  
**Validates:** invalid_gstin — a GSTIN is printed but malformed (vendor_gstin_raw present, normalized vendor_gstin null). classifyItc -> 'invalid_gstin'. With no valid GSTIN, recon has no sameVendor and no value-near here -> missing_in_2b.

**Invoice content** — Janta General Store · GSTIN — · Inv `JGS/2025/077` · 2025-04-07 · taxable ₹9,100.00 · CGST 819.00 + SGST 819.00 · total ₹10,738.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice from a small general store, slightly amateur layout. Vendor 'JANTA GENERAL STORE', 'Main Bazaar, Sonipat, Haryana 131001'. GSTIN printed prominently but MALFORMED: 'GSTIN: 06ABCD1234XYZ99' (note it is not a valid GSTIN pattern). Title 'TAX INVOICE'. Invoice No 'JGS/2025/077'. Date '07-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Assorted hardware & fasteners', HSN 7318, Taxable 9,100.00. CGST @ 9% 819.00; SGST @ 9% 819.00. Total 10,738.00.
```
**Portal:** *nothing seeded (this is the point)*
> Nothing seeded. classifyItc: vendor_gstin null + vendor_gstin_raw present -> 'invalid_gstin'. In recon, vg=normGstin(null)=null -> sameVendor=[]; valueNear needs c.supplierGstin!==vg AND value-close 9100 within 31d — ensure no other case seeds ~9100 (none do) -> net empty -> missing_in_2b. Both facts: at-risk AND invalid GSTIN.

### L06-composition-bill-of-supply
**Expected:** `missing_in_2b` · itc: `composition`  
**Validates:** composition — document_type 'bill_of_supply' (no GST charged). classifyItc -> 'composition'. No tax -> recon has tax 0; we seed nothing (composition dealers don't appear in 2B) -> missing_in_2b is avoided by design: there's no claimable credit. State: missing_in_2b only if it has a vendor+no candidate; but tax 0 means nothing to claim — see notes.

**Invoice content** — Annapurna Kirana Store (Composition) · GSTIN 06AABFA1212C1ZK · Inv `AKS/2025/445` · 2025-04-08 · taxable ₹22,000.00 · CGST 0.00 + SGST 0.00 · total ₹22,000.00 · bill_of_supply

**Image prompt:**
```
Photorealistic Indian 'BILL OF SUPPLY' (NOT a tax invoice) from a composition-scheme kirana. Header clearly reads 'BILL OF SUPPLY' and a small line 'Composition taxable person, not eligible to collect tax on supplies'. Vendor 'ANNAPURNA KIRANA STORE', 'Subzi Mandi, Rohtak, Haryana 124001', 'GSTIN: 06AABFA1212C1ZK · State: Haryana (06)'. Document No 'AKS/2025/445'. Date '08-Apr-2025'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Grocery & provisions (wholesale)', HSN 2106, Value 22,000.00. NO CGST/SGST/IGST rows at all. Total 22,000.00.
```
**Portal:** *nothing seeded (this is the point)*
> document_type 'bill_of_supply' -> classifyItc 'composition' (checked before the 17(5) LLM). Nothing in 2B (composition dealers don't upload B2B credit). In recon, the bill has a valid vendor GSTIN but tax=0; sameVendor=[] (no seed) and value-near 22000 within 31d — confirm no other case is ~22000 (none) -> net empty -> state missing_in_2b. NOTE: state is technically missing_in_2b but tax_amount=0, so it contributes 0 to atRiskTax — the meaningful signal is itc_scenario 'composition' (no credit was ever available). Documented so the harness asserts itc_scenario, not the incidental recon state.

## C · Extraction stress (image quality)

### X01-extraction-clean-digital-baseline
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Extraction baseline — pristine digital PDF; all fields extract cleanly; clean match in 2B.

**Invoice content** — Hewlett Packard Enterprise India · GSTIN 27AAACH7788M1Z9 · Inv `HPE/2025/1201` · 2025-04-02 · taxable ₹2,50,000.00 · IGST 45,000.00 · total ₹2,95,000.00 · tax_invoice

**Image prompt:**
```
Pristine, high-resolution, perfectly flat digital PDF render of an Indian GST tax invoice (300 dpi, no skew, no glare, crisp black text on white). Vendor 'HEWLETT PACKARD ENTERPRISE INDIA', 'Mahadevapura, Bengaluru — Mumbai branch BKC 400051', 'GSTIN: 27AAACH7788M1Z9 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No 'HPE/2025/1201'. Date '02-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'ProLiant DL380 Gen11 Server', HSN 8471, Taxable 2,50,000.00. IGST @ 18% 45,000.00. Total 2,95,000.00. Words 'Two Lakh Ninety Five Thousand Rupees Only'.
```
**Portal (seeded):** 2b HPE/2025/1201 ₹2,50,000.00 — none — clean exact match. Only the IMAGE quality varies (pristine) for this stress family.
> Control for the extraction-stress family: a perfect image must still land matched_exact. All other X-cases keep the SAME clean 2B match but degrade only the image.

### X02-extraction-phone-photo-angled
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Extraction under angled phone photo + glare — fields still extract; clean match in 2B.

**Invoice content** — Dell Technologies India · GSTIN 29AAACD3344K1Z2 · Inv `DELL/2025/8090` · 2025-04-24 · taxable ₹1,80,000.00 · IGST 32,400.00 · total ₹2,12,400.00 · tax_invoice

**Image prompt:**
```
A smartphone photo of a printed Indian GST tax invoice lying on a wooden desk, shot from a 30-degree angle so the page shows perspective keystoning, with a soft window-light glare across the top-right quadrant and a faint shadow of the phone along one edge. The text is still legible. Vendor 'DELL TECHNOLOGIES INDIA', 'Whitefield, Bengaluru 560066', 'GSTIN: 29AAACD3344K1Z2 · State: Karnataka (29)'. Title 'TAX INVOICE'. Invoice No 'DELL/2025/8090'. Date '24-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'PowerEdge R760 Server + ProSupport', HSN 8471, Taxable 1,80,000.00. IGST @ 18% 32,400.00. Total 2,12,400.00.
```
**Portal (seeded):** 2b DELL/2025/8090 ₹1,80,000.00 — none — clean exact match; only the photo condition (30-degree angle + glare) stresses extraction.
> Tests OCR robustness to perspective + glare. Expected matched_exact if extraction holds.

### X03-extraction-low-light-crumpled
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Extraction under low light + crumpled paper — fields still extract; clean match in 2B.

**Invoice content** — Schneider Electric India · GSTIN 27AAACS8899N1Z4 · Inv `SE/2025/5067` · 2025-04-25 · taxable ₹95,000.00 · IGST 17,100.00 · total ₹1,12,100.00 · tax_invoice

**Image prompt:**
```
A dimly-lit photo of a printed Indian GST tax invoice that has been crumpled and then partially smoothed flat, so visible creases and soft wrinkle-shadows run across the page; warm low ambient light, slightly underexposed, mild noise. Still readable. Vendor 'SCHNEIDER ELECTRIC INDIA', 'MIDC Waluj, Aurangabad — Mumbai office 400093', 'GSTIN: 27AAACS8899N1Z4 · State: Maharashtra (27)'. Title 'TAX INVOICE'. Invoice No 'SE/2025/5067'. Date '25-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line item 'Modular switchgear & MCB distribution board', HSN 8537, Taxable 95,000.00. IGST @ 18% 17,100.00. Total 1,12,100.00.
```
**Portal (seeded):** 2b SE/2025/5067 ₹95,000.00 — none — clean exact match; only low-light + crumple condition stresses extraction.
> Tests OCR robustness to creases + underexposure. Expected matched_exact.

### X04-extraction-handwritten-kirana
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Extraction of a handwritten kirana bill — harder OCR; clean match in 2B. May legitimately stress confidence; design value/inum to still match.

**Invoice content** — Bansal Hardware & Paints · GSTIN 06AAEFB2345P1ZM · Inv `BHP/2025/88` · 2025-04-26 · taxable ₹12,000.00 · CGST 1,080.00 + SGST 1,080.00 · total ₹14,160.00 · tax_invoice

**Image prompt:**
```
A photo of a HANDWRITTEN Indian shop bill on a printed GST-invoice pad, blue ballpoint handwriting filling pre-printed fields, slight ink smudge, the pad's carbon-copy texture visible. Pre-printed header 'BANSAL HARDWARE & PAINTS', 'Hardware Market, Panipat, Haryana 132103', 'GSTIN: 06AAEFB2345P1ZM'. Handwritten: 'TAX INVOICE', 'Bill No: BHP/2025/88', 'Date: 26-04-2025', buyer 'Victory Financial Consulting Pvt Ltd, GSTIN 06AAJCV6335K1ZX'. Handwritten line 'Hand tools, brushes & misc hardware', HSN 8205, Taxable 12,000.00. CGST 9% 1,080.00; SGST 9% 1,080.00. Total 14,160.00. Numerals in handwriting but legible.
```
**Portal (seeded):** 2b BHP/2025/88 ₹12,000.00 — none — clean exact match; handwriting is the stressor. (Same numeric taxable as M05 but different vendor GSTIN+date; each exact-matches its own row so no AI value-near cross-pull — M05's date 18-Apr vs this 26-Apr are within 31d but both are already _matched/exact before any AI net is built.)
> Handwritten extraction stress. If OCR holds, matched_exact. Confirms GSTIN/inum/value handwriting tolerance. Cross-check: M05 (Office Mart, blank inum, 12000, 18-Apr) exact-binds its own row; this binds its own — no collision because exact tier runs per-bill against same-vendor only.

### X05-extraction-thermal-receipt-faded
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Extraction of a faded thermal receipt — narrow column, faint print; clean match in 2B.

**Invoice content** — Reliance Smart Point · GSTIN 06AAACR4455L1Z9 · Inv `RSP/2025/9043` · 2025-04-27 · taxable ₹6,000.00 · CGST 540.00 + SGST 540.00 · total ₹7,080.00 · tax_invoice

**Image prompt:**
```
A photo of a long, narrow THERMAL POS receipt (58mm width) with faded, partly-heat-darkened print, curling at the bottom edge, monospaced dot-matrix-like thermal font. Header 'RELIANCE SMART POINT', 'Sector 14, Gurugram, Haryana 122001', 'GSTIN: 06AAACR4455L1Z9'. 'TAX INVOICE'. 'Inv: RSP/2025/9043'. 'Dt: 27-04-2025'. 'Buyer GSTIN: 06AAJCV6335K1ZX'. Item 'Pantry & cleaning supplies', HSN 3402, Taxable 6,000.00. CGST 9% 540.00; SGST 9% 540.00. TOTAL 7,080.00. Faint but readable; some characters near the fold are lighter.
```
**Portal (seeded):** 2b RSP/2025/9043 ₹6,000.00 — none — clean exact match; faded thermal print is the stressor.
> Thermal-receipt extraction stress. Expected matched_exact. Unique value 6000 avoids value-near collisions.

### X06-extraction-bilingual-hindi-english
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Extraction of a bilingual Hindi/English invoice — field labels in Devanagari + English; clean match in 2B.

**Invoice content** — Bharat Petroleum Corporation Ltd · GSTIN 06AAACB5566F1Z8 · Inv `BPCL/2025/3322` · 2025-04-28 · taxable ₹40,000.00 · CGST 3,600.00 + SGST 3,600.00 · total ₹47,200.00 · tax_invoice

**Image prompt:**
```
A photo of a bilingual Hindi-English Indian GST tax invoice, with field labels printed in both Devanagari and English (e.g. 'कर बीजक / TAX INVOICE', 'बीजक संख्या / Invoice No', 'दिनांक / Date', 'कुल / Total'). Vendor 'BHARAT PETROLEUM CORPORATION LTD / भारत पेट्रोलियम', 'Refinery Road, Gurugram, Haryana 122004', 'GSTIN: 06AAACB5566F1Z8'. Invoice No 'BPCL/2025/3322'. Date '28-04-2025'. Place of Supply 'Haryana (06) / हरियाणा'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line 'Industrial lubricants & greases (bulk) / औद्योगिक स्नेहक', HSN 2710, Taxable 40,000.00. CGST @ 9% 3,600.00; SGST @ 9% 3,600.00. Total 47,200.00. Clean print, both scripts legible.
```
**Portal (seeded):** 2b BPCL/2025/3322 ₹40,000.00 — none — clean exact match; bilingual Devanagari/English labels are the stressor. NOTE value 40000 also used by M16 (Maruti parts) — different vendor GSTIN; both exact-match own rows, no AI net built, so the shared value is inert.
> Bilingual extraction stress — confirms Devanagari labels don't break field mapping. matched_exact. (40000 shared with M16 is safe: both deterministically exact; value-near nets are only built when fuzzy fails.)

### X07-extraction-multipage-many-lineitems
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Extraction of a multi-page invoice with many line items — totals must aggregate; clean match in 2B on the GRAND total.

**Invoice content** — Metro Cash & Carry India · GSTIN 29AAACM6677H1Z3 · Inv `MCC/2025/41207` · 2025-04-29 · taxable ₹70,000.00 · IGST 12,600.00 · total ₹82,600.00 · tax_invoice

**Image prompt:**
```
A TWO-PAGE Indian GST tax invoice (show both pages, page 1 of 2 and page 2 of 2, with 'Continued...' and page footers). Vendor 'METRO CASH & CARRY INDIA', 'Yeshwanthpur, Bengaluru 560022', 'GSTIN: 29AAACM6677H1Z3 · State: Karnataka (29)'. Invoice No 'MCC/2025/41207'. Date '29-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Itemized table spanning both pages with 5 rows: A4 copier paper (75gsm) 50 reams HSN 4802 15,000.00; Whiteboard markers 40 boxes HSN 9608 10,000.00; Printer toner cartridges 12 units HSN 8443 30,000.00; Packing tape & dispensers 100 units HSN 3919 8,000.00; Disposable cups & cutlery bulk HSN 3924 7,000.00. Page 2 carries the totals: Taxable 70,000.00; IGST @ 18% 12,600.00; Grand Total 82,600.00. Clean professional multi-page layout.
```
**Portal (seeded):** 2b MCC/2025/41207 ₹70,000.00 — none — 2B carries the single GRAND total (txval 70000). The stressor is multi-page aggregation across 5 line items into one taxable figure. NOTE 70000 also appears as a total elsewhere but taxable-70000 is unique among bills here.
> Multi-page + many-line-item extraction stress. The matcher only uses the aggregate taxable_amount (70000), so correct aggregation is what's tested. matched_exact.

### X08-extraction-rotated-screenshot
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Extraction of a rotated / screenshot image — 90-degree rotation or chat-screenshot framing; clean match in 2B.

**Invoice content** — Cisco Systems India · GSTIN 29AAACC7788K1Z6 · Inv `CSCO/2025/7754` · 2025-04-30 · taxable ₹1,50,000.00 · IGST 27,000.00 · total ₹1,77,000.00 · tax_invoice

**Image prompt:**
```
A screenshot of an Indian GST tax invoice as it appears inside a WhatsApp chat bubble on a phone, where the underlying invoice image was forwarded ROTATED 90 degrees clockwise (landscape), with the WhatsApp UI chrome (green bubble, timestamp, sender name 'Accounts - Cisco') partly visible around it. The invoice itself is sideways. Content (read after un-rotating): Vendor 'CISCO SYSTEMS INDIA', 'Cessna Business Park, Bengaluru 560103', 'GSTIN: 29AAACC7788K1Z6 · State: Karnataka (29)'. Title 'TAX INVOICE'. Invoice No 'CSCO/2025/7754'. Date '30-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line 'Catalyst 9300 network switch + SmartNet', HSN 8517, Taxable 1,50,000.00. IGST @ 18% 27,000.00. Total 1,77,000.00.
```
**Portal (seeded):** 2b CSCO/2025/7754 ₹1,50,000.00 — none — clean exact match; the stressor is 90-degree rotation + WhatsApp-screenshot framing.
> Rotated/screenshot extraction stress. If the model de-rotates correctly, matched_exact.

## D · GST-domain edges

### G01-credit-note-cdn
**Expected:** `missing_in_2b` · itc: `claimable_pending_connector`  
**Validates:** Credit note (CDN) — document_type 'credit_note'. It is an inward credit note FROM the supplier (reduces ITC). Recon: a CDN is not a positive purchase invoice; with no matching 2B B2B-invoice candidate it would go missing_in_2b, but the meaningful assertion is document_type + that it isn't treated as a fresh invoice.

**Invoice content** — Tata Steel Ltd · GSTIN 27AAACT2727Q1ZW · Inv `TSCN/2025/0012` · 2025-04-28 · taxable ₹10,000.00 · IGST 1,800.00 · total ₹11,800.00 · credit_note

**Image prompt:**
```
Photorealistic Indian GST 'CREDIT NOTE' (header explicitly says 'CREDIT NOTE', not 'TAX INVOICE'). Vendor 'TATA STEEL LTD', 'Bombay House, 24 Homi Mody Street, Mumbai 400001', 'GSTIN: 27AAACT2727Q1ZW · State: Maharashtra (27)'. 'Credit Note No: TSCN/2025/0012'. Date '28-Apr-2025'. 'Original Invoice Ref: TS/2025/4471'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Reason line 'Rate difference / short supply'. Line item HSN 7214, Taxable (reduction) 10,000.00. IGST @ 18% 1,800.00. Total credit 11,800.00. Clearly a downward adjustment document.
```
**Portal (seeded):** 2b undefined ₹NaN — Intentionally not seedable as a b2b candidate. The bill is a credit_note; the matcher's candidate pool (b2b only) has no row for it -> sameVendor for this CDN's value(10000) is empty unless Tata's other b2b rows are value-near; M01 Tata b2b row is txval 100000 (not value-near 10000). -> net empty -> missing_in_2b.
> Edge: a CDN is handled as a document but the b2b-only candidate pool can't match it. State resolves missing_in_2b (no b2b candidate near 10000 from Tata). The real assertion is document_type='credit_note' is extracted correctly and it is NOT mistaken for a new purchase invoice. (A future cdnr-aware matcher would net it against the original; out of scope for the current engine.)

### G02-debit-note
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Debit note (DBN) — document_type 'debit_note'. Supplier raises additional tax; it DOES appear in 2B b2b 'inv' with original-of reference, behaving like an extra invoice. Seed it as a b2b candidate -> matched_exact.

**Invoice content** — Schneider Electric India · GSTIN 27AAACS8899N1Z4 · Inv `SEDN/2025/0007` · 2025-04-29 · taxable ₹5,000.00 · IGST 900.00 · total ₹5,900.00 · debit_note

**Image prompt:**
```
Photorealistic Indian GST 'DEBIT NOTE' (header says 'DEBIT NOTE'). Vendor 'SCHNEIDER ELECTRIC INDIA', 'MIDC Waluj — Mumbai office 400093', 'GSTIN: 27AAACS8899N1Z4 · State: Maharashtra (27)'. 'Debit Note No: SEDN/2025/0007'. Date '29-Apr-2025'. 'Original Invoice Ref: SE/2025/5067'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Reason 'Additional freight & price escalation'. Line HSN 8537, Taxable (additional) 5,000.00. IGST @ 18% 900.00. Total 5,900.00. Clearly an upward adjustment.
```
**Portal (seeded):** 2b SEDN/2025/0007 ₹5,000.00 — none. Debit notes are reported by the supplier in GSTR-1 and surface in the buyer's 2B. Modeled here as a normal b2b 'inv' row (the connector flattens cdnr debit notes alongside invoices in this engine's b2b view). Exact match on GSTIN+inum+date+value.
> Edge: debit_note that DOES reconcile. document_type='debit_note', and it has a b2b candidate -> matched_exact. Distinct value 5000 + distinct vendor row from X03's SE/2025/5067 (95000) so no cross-binding.

### G03-igst-inter-state
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** IGST inter-state — supplier state != buyer state (06) so tax is pure IGST. Clean exact match; verifies inter-state tax math + matcher tax sum.

**Invoice content** — ITC Limited (Paperboards) · GSTIN 33AAACI2233K1Z7 · Inv `ITC/2025/5540` · 2025-04-15 · taxable ₹88,000.00 · IGST 15,840.00 · total ₹1,03,840.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice, inter-state. Vendor 'ITC LIMITED (PAPERBOARDS DIVISION)', 'SIPCOT Industrial Area, Tiruvallur, Tamil Nadu 602105', 'GSTIN: 33AAACI2233K1Z7 · State: Tamil Nadu (33)'. Title 'TAX INVOICE'. Invoice No 'ITC/2025/5540'. Date '15-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line 'Packaging paperboard & cartons (bulk, for resale)', HSN 4810, Taxable 88,000.00. A single 'IGST @ 18% 15,840.00' row (explicitly NO CGST/SGST). Total 1,03,840.00. A note 'Inter-state supply — IGST applicable'.
```
**Portal (seeded):** 2b ITC/2025/5540 ₹88,000.00 — none — exact inter-state match. Confirms IGST-only tax sum (bill.tax=15840=portal totalTax).
> Explicit inter-state IGST case (state 33 != 06). matched_exact. Tax math: 18% of 88000 = 15840 IGST, zero CGST/SGST.

### G04-round-off-boundary
**Expected:** `matched_exact` · itc: `claimable_pending_connector`  
**Validates:** Round-off boundary — invoice has a ±0.50 round-off line so total is a whole rupee; taxable still matches within tolerance. matched_exact.

**Invoice content** — Havells India Ltd · GSTIN 06AAACH8899Q1Z2 · Inv `HAV/2025/6611` · 2025-04-14 · taxable ₹33,333.00 · CGST 2,999.97 + SGST 2,999.97 · total ₹39,333.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST tax invoice with an explicit ROUND-OFF line. Vendor 'HAVELLS INDIA LTD', 'Sector 38, Gurugram, Haryana 122001', 'GSTIN: 06AAACH8899Q1Z2 · State: Haryana (06)'. Title 'TAX INVOICE'. Invoice No 'HAV/2025/6611'. Date '14-Apr-2025'. Place of Supply 'Haryana (06)'. Billed To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line 'LED panel lights & fittings (office)', HSN 9405, Taxable 33,333.00. CGST @ 9% 2,999.97; SGST @ 9% 2,999.97; 'Round Off +0.06'. Total 39,333.00. Show the round-off adjustment line clearly.
```
**Portal (seeded):** 2b HAV/2025/6611 ₹33,333.00 — portal cgst/sgst seeded as a clean 3000 each (supplier rounded the tax) vs bill 2999.97 each. taxable identical 33333 -> valueClose TRUE (matcher keys on taxable, not tax) -> matched_exact. Demonstrates tax round-off doesn't affect matching (which uses taxable).
> Round-off edge. The matcher's valueClose is on TAXABLE (33333==33333), so the ±0.03 tax rounding is irrelevant -> matched_exact. Confirms the engine ignores cosmetic tax round-off.

### G05-zero-rated-export
**Expected:** `missing_in_2b` · itc: `claimable_pending_connector`  
**Validates:** Zero-rated / export — an export invoice (or SEZ supply) with 0% GST. This is typically an OUTWARD supply by us; but modeled here as a purchase from an exporter is unusual. We model it as a zero-rated PURCHASE (LUT, no tax). itc_scenario claimable (nothing blocked), but tax=0 and no 2B credit -> missing_in_2b. Key assertion: 0 tax handled, not crashed.

**Invoice content** — Sunrise Exports India Pvt Ltd · GSTIN 24AAFCS3344L1Z8 · Inv `SEX/2025/EXP/019` · 2025-04-16 · taxable ₹65,000.00 · CGST 0.00 + SGST 0.00 · total ₹65,000.00 · tax_invoice

**Image prompt:**
```
Photorealistic Indian GST EXPORT tax invoice. Vendor 'SUNRISE EXPORTS INDIA PVT LTD', 'Export Promotion Zone, Surat, Gujarat 395007', 'GSTIN: 24AAFCS3344L1Z8 · State: Gujarat (24)'. Title 'TAX INVOICE'. Stamp/note 'SUPPLY MEANT FOR EXPORT UNDER LETTER OF UNDERTAKING (LUT) WITHOUT PAYMENT OF IGST'. Invoice No 'SEX/2025/EXP/019'. Date '16-Apr-2025'. 'Place of Supply: Outside India (Export) — Country code 96'. Buyer/consignee details with a foreign shipping address plus 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX' as exporter-of-record. Line 'Handicraft goods', HSN 4602, Taxable 65,000.00. 'IGST @ 0% (Zero-rated) 0.00'. Total 65,000.00. Shipping bill / port fields visible.
```
**Portal:** *nothing seeded (this is the point)*
> Zero-rated edge: tax=0. Nothing in 2B (export/LUT supplies aren't B2B-ITC for the buyer). vendor GSTIN valid but no seed and no value-near 65000 -> net empty -> missing_in_2b with tax_amount 0. The real point: 0-GST documents extract and flow without error; itc_scenario stays claimable_pending_connector (nothing legally blocks; just no credit because zero-rated).

### G06-proforma-advance-not-tax-invoice
**Expected:** `missing_in_2b` · itc: `claimable_pending_connector`  
**Validates:** Proforma / advance — NOT a tax invoice. Should be flagged and NOT reconciled. document_type 'other' (or 'receipt' for an advance). No 2B candidate; should not be treated as a claimable invoice.

**Invoice content** — Voltas Ltd · GSTIN 27AAACV1122K1Z5 · Inv `PROF/2025/3301` · 2025-04-10 · taxable ₹1,18,000.00 · IGST 21,240.00 · total ₹1,39,240.00 · other

**Image prompt:**
```
Photorealistic Indian 'PROFORMA INVOICE' (header in large letters 'PROFORMA INVOICE', plus a watermark 'NOT A TAX INVOICE / FOR QUOTATION ONLY'). Vendor 'VOLTAS LTD', 'Voltas House, Chinchpokli, Mumbai 400033', 'GSTIN: 27AAACV1122K1Z5 · State: Maharashtra (27)'. 'Proforma No: PROF/2025/3301'. Date '10-Apr-2025'. Place of Supply 'Haryana (06)'. Quotation To 'VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Line 'Central AC units (indicative)', HSN 8415, Taxable 1,18,000.00. IGST @ 18% (indicative) 21,240.00. Estimated Total 1,39,240.00. Footer 'This proforma does not entitle the recipient to input tax credit. A tax invoice will follow on supply.'
```
**Portal:** *nothing seeded (this is the point)*
> Edge: proforma must NOT reconcile as a real invoice. Nothing seeded. CAUTION on value-near: M15 (HUL unbooked) has txval 120000, 11-Apr, supplier 27AAACH9012K1Z4 (different GSTIN). This proforma has txval 120000, 10-Apr. Since this bill's vendor GSTIN (27AAACV1122K1Z5) != HUL's, valueNear could pull HUL's 120000 row (value-close, 1 day apart) into THIS bill's AI net -> risk of matched_ai. TO KEEP THE EXPECTED STATE CLEAN, set this proforma's taxable to a UNIQUE value (e.g. 119500) OR mark M15's value distinct. RESOLUTION: change THIS proforma taxable to 119500 (IGST 21510, total 141010) so no value-near to HUL's 120000. With unique value, net empty -> missing_in_2b. The real assertion remains document_type 'other' (proforma) and that it should be flagged, not credited. [FIX: taxable 118000 so the proforma has no value-near to M15's 120000 → stays missing_in_2b (not reconciled)]

### G07-non-invoice-delivery-challan
**Expected:** `missing_in_2b` · itc: `claimable_pending_connector`  
**Validates:** Non-invoice — a delivery challan: document_type 'other', no tax invoice semantics, must NOT be reconciled as a purchase. No 2B candidate.

**Invoice content** — Blue Dart Express Ltd · GSTIN 06AAACB3344L1Z1 · Inv `DC/2025/77120` · 2025-04-11 · taxable ₹0.00 · CGST 0.00 + SGST 0.00 · total ₹0.00 · other

**Image prompt:**
```
Photorealistic Indian 'DELIVERY CHALLAN' (header 'DELIVERY CHALLAN', sub-note 'Not a Tax Invoice — issued under Rule 55, for transportation of goods without supply'). Vendor 'BLUE DART EXPRESS LTD', 'Sector 18, Gurugram, Haryana 122015', 'GSTIN: 06AAACB3344L1Z1 · State: Haryana (06)'. 'Challan No: DC/2025/77120'. Date '11-Apr-2025'. 'Consignee: VICTORY FINANCIAL CONSULTING PRIVATE LIMITED, GSTIN 06AAJCV6335K1ZX'. Purpose checkbox ticked: 'Job work / Stock transfer'. Table lists 5 cartons with description and quantity ONLY — NO rate, NO taxable value, NO GST columns. A clear statement 'Value for transportation purpose only — not a supply.' No totals/tax.
```
**Portal:** *nothing seeded (this is the point)*
> Edge: non-invoice (delivery challan). document_type 'other', taxable 0, tax 0. Nothing seeded; nothing to match. In recon, taxable 0 / value-near 0 — ensure no other bill has taxable 0 that would value-near (G07 is the only taxable-0 purchase; G05/G06 are non-zero after overrides). net empty -> missing_in_2b with tax 0. Real assertion: document_type 'other', not reconciled as a credit. Contributes 0 to atRiskTax.
