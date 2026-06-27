// One canonical money formatter, replacing the per-component `inr`/`inrCompact`
// copies in ItcOverviewSection, GstView, and CreditDashboard.
//
// Cleanest superset of the three:
//  - `inr`        — full rupee, en-IN grouping, 0 decimals, ₹ prefix.
//  - `inrCompact` — ₹X.XL / ₹X.XXCr abbreviations, negative-safe.
// The compact value is FLOORED to its displayed precision so we never round a
// figure UP (which would overstate a tax/credit amount). e.g. ₹1,99,999 -> ₹1.9L,
// not ₹2.0L.

/** ₹ with Indian grouping, no decimals — for headline figures. */
export function inr(n: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(n)
}

/** Floor `x` to `d` decimal places (never rounds up). */
function floorTo(x: number, d: number): string {
  const f = 10 ** d
  return (Math.floor(x * f) / f).toFixed(d)
}

/** ₹X.XXCr / ₹X.XL / ₹X.XK compact form, negative-safe, floored (never rounds up). */
export function inrCompact(n: number): string {
  const a = Math.abs(n)
  const s = n < 0 ? "-" : ""
  if (a >= 1e7) return `${s}₹${floorTo(a / 1e7, 2)}Cr`
  if (a >= 1e5) return `${s}₹${floorTo(a / 1e5, 2)}L`
  if (a >= 1e3) return `${s}₹${floorTo(a / 1e3, 1)}K`
  return `${s}₹${Math.floor(a)}`
}
