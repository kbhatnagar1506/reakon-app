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
import { checkEgressIp, rawGstCall } from "@/lib/gst/diag"
import { loadContextByGstin } from "@/lib/gst/auth"
import { sync2bByGstin } from "@/lib/gst/sync2b"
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

    // Generic raw shape-capture: hit ONE GST read endpoint verbatim.
    //   ?action=raw&gstin=NN...&path=/gstr2b/all&rtnprd=042026&filenum=1
    // All query params except action & path are forwarded to the GST call;
    // gstin is also used to load the live session context for auth headers.
    if (action === "raw") {
      const gstin = req.nextUrl.searchParams.get("gstin")
      const path = req.nextUrl.searchParams.get("path")
      if (!gstin || !path) {
        return NextResponse.json({ error: "gstin and path query params required" }, { status: 400 })
      }
      const ctx = await loadContextByGstin(gstin)
      if (!ctx) {
        return NextResponse.json({ error: `no active GST session for ${gstin}` }, { status: 400 })
      }
      const query: Record<string, string> = {}
      for (const [k, v] of req.nextUrl.searchParams) {
        if (k !== "action" && k !== "path") query[k] = v
      }
      return NextResponse.json(await rawGstCall({ ctx, path, query }))
    }

    // Backfill the 12-month 2B store for a GSTIN (ops/verification).
    //   ?action=sync2b&gstin=NN...&months=12
    if (action === "sync2b") {
      const gstin = req.nextUrl.searchParams.get("gstin")
      if (!gstin) return NextResponse.json({ error: "gstin query param required" }, { status: 400 })
      const months = Number(req.nextUrl.searchParams.get("months") ?? 12) || 12
      return NextResponse.json(await sync2bByGstin(gstin, { months }))
    }

    return NextResponse.json({ error: `unknown action '${action}' (use egress|search|raw|sync2b)` }, { status: 400 })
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
