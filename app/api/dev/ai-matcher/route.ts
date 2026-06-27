export const runtime = "nodejs"

// Gated regression harness for the AI matching tier. Runs recon-test/ai-matcher-cases
// through the real matchInvoiceAI (Gemini) and reports pass/fail. Read-only — no DB.
//   curl -X POST $APP/api/dev/ai-matcher -H "Authorization: Bearer $CRON_SECRET"
import { NextRequest, NextResponse } from "next/server"
import { matchInvoiceAI } from "@/lib/gemini"
import { AI_MATCH_CASES } from "@/recon-test/ai-matcher-cases"

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  let pass = 0
  const results: Array<Record<string, unknown>> = []

  for (const c of AI_MATCH_CASES) {
    let r
    try {
      r = await matchInvoiceAI(c.bill, c.candidates)
    } catch (e) {
      results.push({ name: c.name, error: e instanceof Error ? e.message : String(e) })
      continue
    }
    const acceptable = new Set([c.expect.verdict, ...(c.accept ?? [])])
    const verdictOk = acceptable.has(r.verdict)
    const idOk = !(c.expect.verdict === "matched" && r.verdict === "matched") || r.matchedCandidateId === c.expect.matchedId
    const ok = verdictOk && idOk
    if (ok) pass++
    results.push({
      name: c.name,
      ok,
      expected: c.expect.verdict + (c.expect.matchedId ? `(${c.expect.matchedId})` : "") + (c.accept ? ` |${c.accept.join("/")}` : ""),
      got: r.verdict + (r.matchedCandidateId ? `(${r.matchedCandidateId})` : "") + ` [${r.confidence}]`,
      ...(ok ? {} : { reasoning: r.reasoning }),
    })
  }

  return NextResponse.json({ pass, total: AI_MATCH_CASES.length, results })
}
