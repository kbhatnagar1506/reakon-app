// Shared formatting for WhatsApp copy. Indian digit grouping with the ₹ symbol
// (₹2,277 / ₹1,08,400 — lakh/crore grouping, never Western thousands).

export function inr(n: number | null): string {
  if (n === null) return "—"
  return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
