import { createHash } from "crypto"

// Fixed namespace for Reakon — never change this or all user IDs rotate.
// UUID v5 of the string "reakon.in" in the DNS namespace.
const NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8" // RFC 4122 DNS namespace

function uuidV5(namespace: string, name: string): string {
  const nsBytes = Buffer.from(namespace.replace(/-/g, ""), "hex")
  const nameBytes = Buffer.from(name, "utf8")
  const hash = createHash("sha1").update(nsBytes).update(nameBytes).digest()
  // Set version 5 and RFC 4122 variant bits
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const h = hash.toString("hex")
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`
}

/**
 * Deterministic UUID v5 for a phone-based account.
 * phoneToUserId("9810222569") always returns the same UUID.
 * The E.164 number (+91...) is embedded in the hash so the ID is
 * tied to the phone — given the phone you can always compute the ID.
 */
export function phoneToUserId(localPhone: string): string {
  const e164 = localPhone.startsWith("+") ? localPhone : `+91${localPhone}`
  return uuidV5(NAMESPACE, `phone:${e164}`)
}

/**
 * Deterministic UUID v5 for an email-based account.
 * emailToUserId("krishna@reakon.in") always returns the same UUID.
 */
export function emailToUserId(email: string): string {
  return uuidV5(NAMESPACE, `email:${email.toLowerCase().trim()}`)
}
