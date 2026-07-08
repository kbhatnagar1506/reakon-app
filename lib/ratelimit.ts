// Tiny in-memory sliding-window rate limiter. Single web dyno today, so a Map is
// enough; a restart just resets the counters (fine for abuse throttling). For a
// multi-dyno future this would move to a shared store (Redis / a DB table).

const hits = new Map<string, number[]>()

/** Returns true if this key is under `max` hits within `windowMs` (and records the
 *  hit); false if it has hit the limit. Keys should be scoped (e.g. `ca-link:<uid>`). */
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= max) { hits.set(key, recent); return false }
  recent.push(now)
  hits.set(key, recent)
  return true
}
