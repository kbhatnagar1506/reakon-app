// Run the AI-matcher test set against the real matchInvoiceAI (Gemini).
//   from the repo root:  npx tsx recon-test/run-ai-matcher.ts
import fs from "node:fs"
import { matchInvoiceAI } from "../lib/gemini"
import { AI_MATCH_CASES } from "./ai-matcher-cases"

// Load .env.local into process.env. lib/gemini's client() reads env lazily
// (on the first call), so this runs in time even with static imports above.
for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const i = line.indexOf("=")
  if (i > 0 && !line.trim().startsWith("#")) {
    const k = line.slice(0, i).trim()
    const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "")
    if (!(k in process.env)) process.env[k] = v
  }
}

;(async () => {
  let pass = 0
  const fails: string[] = []

  for (const c of AI_MATCH_CASES) {
    let r
    try {
      r = await matchInvoiceAI(c.bill, c.candidates)
    } catch (e) {
      console.log(`💥 ${c.name} — ERROR: ${(e as Error).message}`)
      fails.push(c.name)
      continue
    }
    const acceptable = new Set([c.expect.verdict, ...(c.accept ?? [])])
    const verdictOk = acceptable.has(r.verdict)
    const idOk = !(c.expect.verdict === "matched" && r.verdict === "matched") || r.matchedCandidateId === c.expect.matchedId
    const got = `${r.verdict}${r.matchedCandidateId ? `(${r.matchedCandidateId})` : ""} [${r.confidence}]`

    if (verdictOk && idOk) {
      pass++
      console.log(`✅ ${c.name}  →  ${got}`)
    } else {
      fails.push(c.name)
      const exp = `${c.expect.verdict}${c.expect.matchedId ? `(${c.expect.matchedId})` : ""}${c.accept ? ` | accept: ${c.accept.join("/")}` : ""}`
      console.log(`❌ ${c.name}\n     expected: ${exp}\n     got:      ${got}\n     reason:   ${r.reasoning.slice(0, 160)}`)
    }
  }

  console.log(`\n${pass}/${AI_MATCH_CASES.length} passed${fails.length ? `  ·  failed: ${fails.join(", ")}` : "  🎉"}`)
})()
