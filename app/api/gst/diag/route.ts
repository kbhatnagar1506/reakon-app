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
import { checkEgressIp, rawGstCall, imsProbeSections } from "@/lib/gst/diag"
import { loadContextByGstin } from "@/lib/gst/auth"
import { sync2bByGstin, summarize1 } from "@/lib/gst/sync2b"
import { getMonthInvoices } from "@/lib/gst/returns"
import { getProvider, GstError } from "@/lib/gst"
import { redactSecrets } from "@/lib/gst/errors"
import { createServerClient } from "@/lib/supabase/server"
import { signedUrl } from "@/lib/storage"
import { extractDocumentFields } from "@/lib/extract"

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

    // Verify the month drill-down read path (read-only): the exact getMonthInvoices()
    // the My GST modal calls, by GSTIN. ?action=month&gstin=NN...&retperiod=022026
    if (action === "month") {
      const gstin = req.nextUrl.searchParams.get("gstin")
      const retperiod = req.nextUrl.searchParams.get("retperiod")
      if (!gstin || !retperiod) {
        return NextResponse.json({ error: "gstin and retperiod (MMYYYY) query params required" }, { status: 400 })
      }
      const supabase = createServerClient()
      const { data: cred } = await supabase
        .from("gst_credentials").select("user_id").eq("gstin", gstin.toUpperCase()).maybeSingle()
      const userId = cred?.user_id as string | undefined
      if (!userId) return NextResponse.json({ error: `no user for ${gstin}` }, { status: 400 })
      const m = await getMonthInvoices(userId, retperiod)
      return NextResponse.json({
        period: m.period, label: m.label, counts: m.counts,
        sampleSale: m.sales[0] ?? null, samplePurchase: m.purchases[0] ?? null, sampleUpload: m.uploads[0] ?? null,
      })
    }

    // Verify the GSTR-1 outward summary read shape + rollup (read-only, does NOT
    // persist). Confirms summarize1() against a filed period before trusting it.
    //   ?action=gstr1&gstin=NN...&retperiod=012026
    if (action === "gstr1") {
      const gstin = req.nextUrl.searchParams.get("gstin")
      const retperiod = req.nextUrl.searchParams.get("retperiod")
      if (!gstin || !retperiod) {
        return NextResponse.json({ error: "gstin and retperiod (MMYYYY) query params required" }, { status: 400 })
      }
      const ctx = await loadContextByGstin(gstin)
      if (!ctx) return NextResponse.json({ error: `no active GST session for ${gstin}` }, { status: 400 })
      const summary = await getProvider().fetch1Summary(ctx, retperiod)
      return NextResponse.json({ retperiod, parsed: summarize1(summary.data), data: summary.data })
    }

    // Re-run extraction on a user's latest document (read-only, does NOT persist).
    // Verifies OCR/needs_review behaviour on the real bytes. ?action=reextract&gstin=NN...
    if (action === "reextract") {
      const gstin = req.nextUrl.searchParams.get("gstin")
      if (!gstin) return NextResponse.json({ error: "gstin query param required" }, { status: 400 })
      const supabase = createServerClient()
      const { data: cred } = await supabase
        .from("gst_credentials").select("user_id").eq("gstin", gstin.toUpperCase()).maybeSingle()
      const userId = cred?.user_id as string | undefined
      if (!userId) return NextResponse.json({ error: `no user for ${gstin}` }, { status: 400 })

      const { data: doc } = await supabase
        .from("documents")
        .select("id, mime_type, original_filename, created_at")
        .eq("user_id", userId).is("deleted_at", null)
        .order("created_at", { ascending: false }).limit(1).maybeSingle()
      if (!doc) return NextResponse.json({ error: "no documents for user" }, { status: 400 })

      const { data: user } = await supabase.from("users").select("gstin").eq("id", userId).maybeSingle()
      const url = await signedUrl({ documentId: doc.id as string, requestingUserId: userId, ttlSeconds: 120 })
      const resp = await fetch(url)
      const bytes = Buffer.from(await resp.arrayBuffer())
      const results = await extractDocumentFields({ bytes, mimeType: doc.mime_type as string, userGstin: (user?.gstin as string) ?? null })
      const result = results[0]

      return NextResponse.json({
        document: { id: doc.id, filename: doc.original_filename, mime: doc.mime_type, received: doc.created_at },
        userGstin: user?.gstin ?? null,
        billCount: results.length,
        result: {
          document_type: result.document_type, direction: result.direction,
          confidence: result.confidence, needs_review: result.needs_review,
          review_reason: result.review_reason,
          vendor_name: result.vendor_name, vendor_gstin: result.vendor_gstin,
          buyer_gstin: result.buyer_gstin, invoice_number: result.invoice_number,
          invoice_date: result.invoice_date, total_amount: result.total_amount,
          taxable_amount: result.taxable_amount, cgst_amount: result.cgst_amount,
          sgst_amount: result.sgst_amount, igst_amount: result.igst_amount,
        },
      })
    }

    // Probe which IMS `section` tokens the portal accepts (IMS bring-up).
    //   ?action=imsprobe&gstin=NN...[&sections=B2B,CDNR,ECO]
    if (action === "imsprobe") {
      const gstin = req.nextUrl.searchParams.get("gstin")
      if (!gstin) return NextResponse.json({ error: "gstin query param required" }, { status: 400 })
      const ctx = await loadContextByGstin(gstin)
      if (!ctx) return NextResponse.json({ error: `no active GST session for ${gstin}` }, { status: 400 })
      const sectionsParam = req.nextUrl.searchParams.get("sections")
      const sections = sectionsParam
        ? sectionsParam.split(",").map((s) => s.trim()).filter(Boolean)
        : ["B2B", "B2BA", "B2BCN", "B2BCNA", "B2BDN", "B2BDNA", "CDNR", "CDNRA", "CDN", "ECO", "ECOA", "ECOM", "ECOMA", "b2b"]
      const probe = await imsProbeSections({ ctx, sections })
      return NextResponse.json({ gstin, accepted: probe.filter((p) => p.ok).map((p) => p.section), probe })
    }

    return NextResponse.json({ error: `unknown action '${action}' (use egress|search|raw|sync2b|gstr1|month|reextract|imsprobe)` }, { status: 400 })
  } catch (e) {
    if (e instanceof GstError) {
      // Surface the typed kind/code + raw payload so bring-up failures are legible.
      return NextResponse.json(
        { error: e.message, kind: e.kind, code: e.code, httpStatus: e.httpStatus, raw: redactSecrets(e.raw) },
        { status: 502 },
      )
    }
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
