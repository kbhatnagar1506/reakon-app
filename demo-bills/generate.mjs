// Generates clean GST tax-invoice HTML files for the demo site.
// Buyer (recipient) = the account holder; tax split (CGST+SGST vs IGST) derived
// from each vendor's GSTIN state code vs the buyer's state.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HTML_DIR = join(__dirname, "_html");
mkdirSync(HTML_DIR, { recursive: true });

const BUYER = {
  name: "VICTORY FINANCIAL CONSULTING PRIVATE LIMITED",
  gstin: "06AAJCV6335K1ZX",
  state: "Haryana",
  stateCode: "06",
  address: "Plot 14, Sector 44, Gurugram, Haryana 122003",
};

const STATE = { "06": "Haryana", "24": "Gujarat", "27": "Maharashtra", "29": "Karnataka", "33": "Tamil Nadu" };

// vendor, gstin, docType, invoice, date, total, gst, item, hsn, addr
const ROWS = [
  ["Tata Steel Ltd", "27AAACT2727Q1ZW", "Tax Invoice", "TS/2026/8583", "2026-05-19", 118000, 18000, "TMT Steel Bars (Fe 500D) — 12mm × 12m", "7214", "Bombay House, 24 Homi Mody St, Mumbai 400001"],
  ["Reliance Digital Retail", "27AABCR1234K1Z9", "Tax Invoice", "RD/26/44120", "2026-05-17", 70800, 10800, "Dell Latitude 5440 Business Laptop", "8471", "Court House, Lokmanya Tilak Marg, Mumbai 400002"],
  ["Suvai Restaurant", "27AAHFS6622L1ZP", "Receipt", "8583", "2026-05-16", 1905, 205, "Restaurant — Food & Beverages (dine-in)", "996331", "Shop 4, FC Road, Pune 411004"],
  ["Honda Cars India Ltd", "06AAACH1100D1Z4", "Tax Invoice", "HCI/2026/2231", "2026-05-13", 845000, 128898, "Honda City VX CVT (Petrol) — Motor Car", "8703", "Plot 1, Sector 40, Gurugram, Haryana 122001"],
  ["Mehta & Associates (Legal)", "27AALFM7788K1ZR", "Tax Invoice", "MA/26-27/014", "2026-05-11", 59000, 9000, "Legal advisory & consultation services", "998213", "402 Nariman Point, Mumbai 400021"],
  ["QuickShip Logistics", "27QUICK1234Z9ZZ", "Tax Invoice", "QS/5521", "2026-05-09", 23600, 3600, "Freight forwarding & logistics services", "996511", "Warehouse 7, Bhiwandi, Thane 421302"],
  ["Reliance Digital Retail", "27AABCR1234K1Z9", "Tax Invoice", "RD/26/44120", "2026-05-17", 70800, 10800, "Dell Latitude 5440 Business Laptop", "8471", "Court House, Lokmanya Tilak Marg, Mumbai 400002"],
  ["BVM Infotech", "27AAFCB2299M1Z0", "Tax Invoice", "BVM/2026/771", "2026-05-07", 17700, 2700, "Annual software maintenance (AMC)", "998313", "12 IT Park, Hinjewadi, Pune 411057"],
  ["Amazon Web Services India", "27AABCA9911P1Z5", "Tax Invoice", "AWS/IN/2026/0593", "2026-05-05", 106200, 16200, "Cloud computing services (EC2, S3, RDS)", "998315", "Bandra Kurla Complex, Mumbai 400051"],
  ["Lakmé Salon", "27AAACL5566N1ZT", "Receipt", "LK/2231", "2026-05-04", 4720, 720, "Salon & grooming services", "999721", "Linking Road, Bandra W, Mumbai 400050"],
  ["Staples India", "27AAACS2244R1Z8", "Tax Invoice", "STP/26/1180", "2026-05-02", 35400, 5400, "Office stationery & supplies (bulk)", "4820", "MIDC, Andheri E, Mumbai 400093"],
  ["Croma — Infiniti Retail", "29AABCI9012C1Z8", "Tax Invoice", "CR/BLR/9921", "2026-05-01", 49560, 7560, 'Samsung 55" QLED 4K Smart TV', "8528", "100ft Road, Indiranagar, Bengaluru 560038"],
  ["GoFreight Carriers", "24AAGCG3311L1Z9", "Tax Invoice", "GF/26/4412", "2026-04-27", 18900, 900, "Goods transport agency (GTA) services", "996511", "Ring Road, Surat, Gujarat 395002"],
  ["Office Mart Supplies", "27AAACO7788Q1Z1", "Tax Invoice", "OM/26/3390", "2026-04-24", 14160, 2160, "Ergonomic office chairs (×4)", "9401", "Sakinaka, Andheri E, Mumbai 400072"],
];

const inr = (n) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(n);
const fmtDate = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 28); }

const seen = new Set();
const manifest = [];

ROWS.forEach((r, i) => {
  const [vendor, gstin, docType, invoice, date, total, gst, item, hsn, addr] = r;
  const vState = gstin.slice(0, 2);
  const taxable = total - gst;
  const intra = vState === BUYER.stateCode;
  const rate = Math.round((gst / taxable) * 100);
  const cgst = intra ? gst / 2 : 0;
  const sgst = intra ? gst / 2 : 0;
  const igst = intra ? 0 : gst;

  const isDup = seen.has(invoice + gstin);
  seen.add(invoice + gstin);
  const n = String(i + 1).padStart(2, "0");
  const name = `${n}-${slug(vendor)}${isDup ? "-DUPLICATE" : ""}`;

  const taxRows = intra
    ? `<tr><td>CGST</td><td class="r">${rate / 2}%</td><td class="r">${inr(cgst)}</td></tr>
       <tr><td>SGST</td><td class="r">${rate / 2}%</td><td class="r">${inr(sgst)}</td></tr>`
    : `<tr><td>IGST</td><td class="r">${rate}%</td><td class="r">${inr(igst)}</td></tr>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{margin:0;padding:0;box-sizing:border-box;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif}
  body{width:794px;background:#fff;color:#1a1a2e;padding:48px 52px}
  .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1a3c8f;padding-bottom:18px}
  .vendor{font-size:24px;font-weight:800;color:#1a3c8f;letter-spacing:-.3px}
  .vaddr{font-size:12px;color:#555;margin-top:6px;max-width:340px;line-height:1.5}
  .vgst{font-size:12px;margin-top:8px;font-weight:600}
  .tag{text-align:right}
  .tag h1{font-size:20px;letter-spacing:2px;color:#1a3c8f;text-transform:uppercase}
  .tag .meta{font-size:12px;color:#444;margin-top:10px;line-height:1.8}
  .tag .meta b{color:#1a1a2e}
  .billto{margin:26px 0 20px;font-size:13px;line-height:1.7}
  .billto .lbl{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#888;margin-bottom:4px}
  .billto .nm{font-weight:700;font-size:14px}
  table{width:100%;border-collapse:collapse;margin-top:6px;font-size:13px}
  th{background:#1a3c8f;color:#fff;text-align:left;padding:10px 12px;font-size:12px;letter-spacing:.4px}
  td{padding:11px 12px;border-bottom:1px solid #e6e8ef}
  .r{text-align:right}
  .items td{vertical-align:top}
  .hsn{color:#777;font-size:11px}
  .totals{width:300px;margin-left:auto;margin-top:16px;font-size:13px}
  .totals td{padding:7px 12px;border:none}
  .totals .grand td{border-top:2px solid #1a3c8f;font-weight:800;font-size:16px;color:#1a3c8f;padding-top:12px}
  .foot{margin-top:42px;display:flex;justify-content:space-between;align-items:flex-end}
  .note{font-size:11px;color:#888;max-width:380px;line-height:1.6}
  .sign{text-align:center;font-size:12px;color:#444}
  .sign .line{margin-top:48px;border-top:1px solid #999;padding-top:6px;width:180px}
  </style></head><body>
  <div class="head">
    <div>
      <div class="vendor">${esc(vendor)}</div>
      <div class="vaddr">${esc(addr)}</div>
      <div class="vgst">GSTIN: ${esc(gstin)} &nbsp;·&nbsp; State: ${STATE[vState] || vState} (${vState})</div>
    </div>
    <div class="tag">
      <h1>${esc(docType)}</h1>
      <div class="meta">
        <div>Invoice No: <b>${esc(invoice)}</b></div>
        <div>Date: <b>${fmtDate(date)}</b></div>
        <div>Place of Supply: <b>${BUYER.state} (${BUYER.stateCode})</b></div>
      </div>
    </div>
  </div>

  <div class="billto">
    <div class="lbl">Billed To</div>
    <div class="nm">${esc(BUYER.name)}</div>
    <div>${esc(BUYER.address)}</div>
    <div>GSTIN: <b>${BUYER.gstin}</b></div>
  </div>

  <table class="items">
    <thead><tr><th style="width:56%">Description</th><th>HSN/SAC</th><th class="r">Taxable Value</th></tr></thead>
    <tbody>
      <tr><td>${esc(item)}<div class="hsn">Qty 1 · Rate ${inr(taxable)}</div></td><td>${hsn}</td><td class="r">${inr(taxable)}</td></tr>
    </tbody>
  </table>

  <table class="totals">
    <tr><td>Taxable Value</td><td class="r">${inr(taxable)}</td></tr>
    ${intra
      ? `<tr><td>CGST @ ${rate / 2}%</td><td class="r">${inr(cgst)}</td></tr><tr><td>SGST @ ${rate / 2}%</td><td class="r">${inr(sgst)}</td></tr>`
      : `<tr><td>IGST @ ${rate}%</td><td class="r">${inr(igst)}</td></tr>`}
    <tr class="grand"><td>Total</td><td class="r">${inr(total)}</td></tr>
  </table>

  <div class="foot">
    <div class="note">This is a computer-generated ${docType.toLowerCase()}. ${vState !== BUYER.stateCode ? "Inter-state supply — IGST applicable." : "Intra-state supply — CGST + SGST applicable."}</div>
    <div class="sign">For ${esc(vendor)}<div class="line">Authorised Signatory</div></div>
  </div>
  </body></html>`;

  writeFileSync(join(HTML_DIR, name + ".html"), html);
  manifest.push(name);
});

console.log(manifest.join("\n"));
