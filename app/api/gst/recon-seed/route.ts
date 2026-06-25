export const runtime = "nodejs"

// CRON_SECRET-gated TEST endpoint: seed (or clear) a GSTR-2B/2A "portal reflection"
// for the reconciliation test dataset. NOT a product route.
//
//   seed:  POST {action:"seed", gstin, twob?:{period,suppliers[]}, twoa?:{period,suppliers[]}}
//   clear: POST {action:"clear", gstin, twobPeriod?, twoaPeriod?}

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { seedReconTest, clearReconTest, type ReconSeedInput } from "@/lib/gst/recon-seed"

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  try {
    const body = await req.json()
    const gstin = String(body?.gstin ?? "").trim().toUpperCase()
    if (!gstin) return NextResponse.json({ error: "gstin required" }, { status: 400 })

    const supabase = createServerClient()
    const { data } = await supabase.from("gst_credentials").select("user_id").eq("gstin", gstin).maybeSingle()
    const userId = data?.user_id as string | undefined
    if (!userId) return NextResponse.json({ error: `no user for ${gstin}` }, { status: 400 })

    if (body.action === "clear") {
      await clearReconTest(userId, { twob: body.twobPeriod, twoa: body.twoaPeriod })
      return NextResponse.json({ ok: true, cleared: { twob: body.twobPeriod ?? null, twoa: body.twoaPeriod ?? null } })
    }

    const input: ReconSeedInput = { gstin, twob: body.twob, twoa: body.twoa }
    const result = await seedReconTest(userId, input)
    return NextResponse.json({ ok: true, seeded: result })
  } catch (e) {
    console.error("[gst/recon-seed]", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "seed failed" }, { status: 500 })
  }
}
