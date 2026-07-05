// Pilot gate — signup is invite-only during the pilot program.
//
// A WhatsApp number may create an account ONLY if it appears in the
// PILOT_ALLOWED_PHONES config var (comma / space / newline-separated 10-digit
// numbers). You "approve" someone by adding their number to that Heroku config
// var — a config change auto-restarts the dynos, no code deploy needed. Everyone
// else is routed to book a sales call.
//
// Enforced server-side in /api/otp/send (register), /api/otp/verify (register)
// and surfaced by /api/auth/pilot-check — the UI gate alone is never trusted.

export const SALES_CAL_URL = "https://cal.com/reakon.in/45min"

/** Last 10 digits of any phone input (strips +91, spaces, punctuation). */
export function normalizePhone(raw: string | null | undefined): string {
  const d = (raw ?? "").replace(/\D/g, "")
  return d.length > 10 ? d.slice(-10) : d
}

/** True iff this number is on the pilot allow-list. An unset/empty
 *  PILOT_ALLOWED_PHONES means NOBODY is approved (fully invite-only) — set the
 *  config var with your approved numbers to open the gate for them. */
export function isPilotApproved(phone: string | null | undefined): boolean {
  const p = normalizePhone(phone)
  if (p.length !== 10) return false
  const allow = (process.env.PILOT_ALLOWED_PHONES ?? "")
    .split(/[\s,]+/)
    .map((x) => normalizePhone(x))
    .filter((x) => x.length === 10)
  return allow.includes(p)
}
