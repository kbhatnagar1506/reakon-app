// Cross-field arithmetic check for extracted/imported bills — the missing "does
// taxable + taxes actually equal the total?" guard. Before this, a bill whose
// figures didn't add up sailed through extraction, bulk import AND manual edits
// silently, and the wrong number flowed into every ITC figure downstream.
//
// Tolerance: max(₹1, 0.5% of total) — invoices legitimately round per line item,
// carry freight/TCS oddities, or drop paise; we only flag gaps a human should see.
// A failed check NEVER blocks a save (the bill may faithfully copy a genuinely
// wrong invoice) — it sets needs_review with reason `arithmetic_mismatch:<delta>`.

export interface ArithmeticCheck {
  ok: boolean
  /** total − (taxable + cgst + sgst + igst + cess), rounded to paise. 0 when unknowable. */
  delta: number
  /** needs_review reason string, null when the figures add up (or can't be checked). */
  reason: string | null
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function checkArithmetic(f: {
  taxable_amount: number | null
  cgst_amount: number | null
  sgst_amount: number | null
  igst_amount: number | null
  cess_amount: number | null
  total_amount: number | null
}): ArithmeticCheck {
  // Not checkable without both sides — other gates (no_total) own that case.
  if (f.total_amount == null || f.taxable_amount == null) return { ok: true, delta: 0, reason: null }

  const parts = r2(
    Number(f.taxable_amount) +
    Number(f.cgst_amount ?? 0) + Number(f.sgst_amount ?? 0) +
    Number(f.igst_amount ?? 0) + Number(f.cess_amount ?? 0),
  )
  const delta = r2(Number(f.total_amount) - parts)
  const tolerance = Math.max(1, 0.005 * Math.abs(Number(f.total_amount)))
  if (Math.abs(delta) <= tolerance) return { ok: true, delta, reason: null }
  return { ok: false, delta, reason: `arithmetic_mismatch:${delta}` }
}
