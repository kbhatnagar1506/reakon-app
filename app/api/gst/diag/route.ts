export const runtime = "nodejs"

// GST connector bring-up diagnostics. Protected with CRON_SECRET (Bearer), same as
// the cron routes — NOT a public endpoint. Use it to confirm, in order:
//   1) ?action=egress  → which IP WhiteBooks calls actually leave from (vs the
//      registered QuotaGuard IP). Run on a DEPLOYED dyno; local egress is your laptop.
//   2) ?action=search&gstin=NNAAAAANNNNANZN → the first real /public/search call
//      (no taxpayer consent needed). Returns the normalized result AND the raw payload
//      so we can confirm WhiteBooks' real response shape during bring-up.
//
//   curl -H "Authorization: Bearer $CRON_SECRET" \
//     "https://reakon-auth-82d7cb8eea61.herokuapp.com/api/gst/diag?action=egress"

import { NextRequest, NextResponse } from "next/server"
import { checkEgressIp } from "@/lib/gst/diag"
import { getProvider, GstError } from "@/lib/gst"

function authorized(req: NextRequest): boolean {
  const auth = req.headers.get("authorization") ?? ""
  const secret = process.env.CRON_SECRET
  return !!secret && auth === `Bearer ${secret}`
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const action = req.nextUrl.searchParams.get("action") ?? "egress"

  try {
    if (action === "egress") {
      return NextResponse.json(await checkEgressIp())
    }

    if (action === "search") {
      const gstin = req.nextUrl.searchParams.get("gstin")
      if (!gstin) {
        return NextResponse.json({ error: "gstin query param required" }, { status: 400 })
      }
      const result = await getProvider().searchGstin(gstin)
      return NextResponse.json({ result })
    }

    return NextResponse.json({ error: `unknown action '${action}' (use egress|search)` }, { status: 400 })
  } catch (e) {
    if (e instanceof GstError) {
      // Surface the typed kind/code + raw payload so bring-up failures are legible.
      return NextResponse.json(
        { error: e.message, kind: e.kind, code: e.code, httpStatus: e.httpStatus, raw: e.raw },
        { status: 502 },
      )
    }
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
