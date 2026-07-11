// One-time data repair: recompute gstr2b_snapshots rollup columns from each row's
// OWN stored raw_payload using the CURRENT summarize2b.
//
// Why: rows synced before the cdnr-netting fix carry a stale itc_available that
// ignores credit notes (verify-numbers invariant 5 catches this as "flatten ≠
// rollup"). The sync's chksum idempotency means GSTN never re-sends an unchanged
// period, so the stale rollup would sit there forever without this repair.
// The raw payload is the source of truth; the rollup is derived — recomputing it
// is safe and idempotent. Dry-run by default; pass --write to apply.
//
//   pnpm tsx scripts/repair-2b-rollups.ts [--write]

import { readFileSync } from "fs"
import { resolve } from "path"

for (const file of [".env.local", ".env"]) {
  try {
    for (const line of readFileSync(resolve(process.cwd(), file), "utf8").split("\n")) {
      const i = line.indexOf("=")
      if (i <= 0 || line.trimStart().startsWith("#")) continue
      const k = line.slice(0, i).trim()
      const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "")
      if (!(k in process.env)) process.env[k] = v
    }
  } catch { /* absent — fine */ }
}

async function main() {
  const { createServerClient } = await import("@/lib/supabase/server")
  const { summarize2b } = await import("@/lib/gst/sync2b")
  const write = process.argv.includes("--write")
  const supabase = createServerClient()

  const { data, error } = await supabase
    .from("gstr2b_snapshots")
    .select("id, user_id, rtnprd, supplier_count, total_docs, total_taxable, total_cgst, total_sgst, total_igst, total_cess, itc_available, itc_unavailable, raw_payload")
    .eq("is_current", true)
    .eq("status", "ready")
  if (error) throw error

  let drifted = 0
  for (const row of data ?? []) {
    const rp = row.raw_payload as Record<string, any> | null
    const docdata = rp?.data?.data?.docdata ?? rp?.data?.docdata ?? rp?.docdata ?? null
    if (!docdata) continue
    const roll = summarize2b(docdata)

    const stored = {
      supplierCount: Number(row.supplier_count ?? 0), totalDocs: Number(row.total_docs ?? 0),
      totalTaxable: Number(row.total_taxable ?? 0), totalCgst: Number(row.total_cgst ?? 0),
      totalSgst: Number(row.total_sgst ?? 0), totalIgst: Number(row.total_igst ?? 0),
      totalCess: Number(row.total_cess ?? 0), itcAvailable: Number(row.itc_available ?? 0),
      itcUnavailable: Number(row.itc_unavailable ?? 0),
    }
    const diffs = (Object.keys(roll) as (keyof typeof roll)[]).filter(
      (k) => Math.abs(Number(roll[k]) - Number(stored[k])) > 0.005,
    )
    if (!diffs.length) continue

    drifted++
    console.log(`\n[${String(row.user_id).slice(0, 8)}] ${row.rtnprd}:`)
    for (const k of diffs) console.log(`  ${String(k).padEnd(15)} stored=${stored[k]}  recomputed=${roll[k]}`)

    if (write) {
      const { error: upErr } = await supabase
        .from("gstr2b_snapshots")
        .update({
          supplier_count: roll.supplierCount, total_docs: roll.totalDocs,
          total_taxable: roll.totalTaxable, total_cgst: roll.totalCgst,
          total_sgst: roll.totalSgst, total_igst: roll.totalIgst,
          total_cess: roll.totalCess, itc_available: roll.itcAvailable,
          itc_unavailable: roll.itcUnavailable,
        })
        .eq("id", row.id)
      if (upErr) console.error(`  UPDATE FAILED: ${upErr.message}`)
      else console.log("  → repaired")
    }
  }

  console.log(`\n${data?.length ?? 0} snapshots scanned, ${drifted} drifted${write ? ", repaired" : " (dry run — pass --write to apply)"}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
