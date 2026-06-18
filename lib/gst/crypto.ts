// Encryption-at-rest for GST taxpayer session secrets (auth_token, txn, sek,
// gst_username PII). AES-256-GCM via node:crypto, mirroring the project's
// node:crypto usage in lib/session.ts. App-side, not pgcrypto.
//
// Storage format (text column): "v1.<kid>.<iv_b64url>.<tag_b64url>.<ct_b64url>"
//   - v1   : format version
//   - kid  : key id (GST_TOKEN_ENC_KEY_ID, default "1") so keys can rotate
//   - iv   : 12-byte random nonce
//   - tag  : 16-byte GCM auth tag
//   - ct   : ciphertext
//
// Key: GST_TOKEN_ENC_KEY = base64 of exactly 32 bytes (`openssl rand -base64 32`).
// The key is read lazily so importing this module never throws at build time.

import { createCipheriv, createDecipheriv, randomBytes } from "crypto"

const ALGO = "aes-256-gcm"
const IV_BYTES = 12
const FORMAT = "v1"

function keyId(): string {
  return process.env.GST_TOKEN_ENC_KEY_ID ?? "1"
}

function key(): Buffer {
  const b64 = process.env.GST_TOKEN_ENC_KEY
  if (!b64) {
    throw new Error("GST_TOKEN_ENC_KEY is not set — cannot encrypt/decrypt GST session secrets")
  }
  const k = Buffer.from(b64, "base64")
  if (k.length !== 32) {
    throw new Error(`GST_TOKEN_ENC_KEY must decode to 32 bytes (got ${k.length}); generate with: openssl rand -base64 32`)
  }
  return k
}

function b64url(buf: Buffer): string {
  return buf.toString("base64url")
}

/** Encrypt a UTF-8 string. Returns the compact "v1.kid.iv.tag.ct" envelope. */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGO, key(), iv)
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return [FORMAT, keyId(), b64url(iv), b64url(tag), b64url(ct)].join(".")
}

/** Decrypt a "v1.kid.iv.tag.ct" envelope back to the original string. */
export function decryptSecret(envelope: string): string {
  const parts = envelope.split(".")
  if (parts.length !== 5 || parts[0] !== FORMAT) {
    throw new Error("Malformed GST secret envelope")
  }
  const [, , ivB64, tagB64, ctB64] = parts
  const iv = Buffer.from(ivB64, "base64url")
  const tag = Buffer.from(tagB64, "base64url")
  const ct = Buffer.from(ctB64, "base64url")
  const decipher = createDecipheriv(ALGO, key(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8")
}

/** Encrypt only when a value is present; pass through null/undefined. */
export function encryptMaybe(plaintext: string | null | undefined): string | null {
  return plaintext == null ? null : encryptSecret(plaintext)
}

export function decryptMaybe(envelope: string | null | undefined): string | null {
  return envelope == null ? null : decryptSecret(envelope)
}
