import { hash, verify } from "@node-rs/argon2"

// All routes importing this file must pin: export const runtime = "nodejs"
// @node-rs/argon2 uses NAPI-RS native binaries — Edge runtime not supported.

// Algorithm enum values from @node-rs/argon2 (Argon2id = 2)
const ARGON2ID = 2

const PASSWORD_OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19456, // 19 MiB — OWASP 2024 baseline
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
}

const OTP_OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19456,
  timeCost: 3, // higher cost: OTP has ~1M candidates, so offline crack is the threat
  parallelism: 1,
  outputLen: 32,
}

// PHC string format embeds algo, version, params and salt — so re-hash detection
// is done by comparing param strings directly.
const PASSWORD_PHC_ID = `$argon2id$v=19$m=${PASSWORD_OPTIONS.memoryCost},t=${PASSWORD_OPTIONS.timeCost},p=${PASSWORD_OPTIONS.parallelism}`

export async function hashPassword(plaintext: string): Promise<string> {
  return hash(plaintext, PASSWORD_OPTIONS)
}

export async function verifyPassword(storedHash: string, plaintext: string): Promise<boolean> {
  return verify(storedHash, plaintext)
}

export async function needsRehash(storedHash: string): Promise<boolean> {
  return !storedHash.startsWith(PASSWORD_PHC_ID)
}

export async function hashOtp(plaintext: string): Promise<string> {
  return hash(plaintext, OTP_OPTIONS)
}

export async function verifyOtp(storedHash: string, plaintext: string): Promise<boolean> {
  return verify(storedHash, plaintext)
}
