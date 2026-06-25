// Reconciliation TEST harness — seeds a GSTR-2B/2A "portal reflection" so forwarded
// test bills reconcile into known states. Builds raw_payloads in the EXACT shape the
// read layer parses (2B: data.data.docdata.b2b[] flat; 2A: data.b2b[].inv[].itms[].itm_det)
// and the rollup columns, then upserts snapshots for a chosen (test) period.
//
// Seeds into a period the real account lacks (e.g. 042025) so it's isolated + deletable.
// NOT for production — invoked only via the CRON_SECRET-gated diag endpoint.

import { createServerClient } from "@/lib/supabase/server"

export interface Seed2bInv {
  inum: string
  dt: string                 // DD-MM-YYYY
  txval: number
  cgst?: number; sgst?: number; igst?: number; cess?: number
  imsStatus?: "A" | "N" | "R" | "P"
  itcavl?: "Y" | "N"
}
export interface Seed2bSupplier { ctin: string; trdnm: string; supfildt: string; invoices: Seed2bInv[] }

export interface Seed2aInv { inum: string; idt: string; txval: number; iamt?: number; camt?: number; samt?: number; csamt?: number; rt?: number }
export interface Seed2aSupplier { ctin: string; fldtr1: string; cfs?: string; invoices: Seed2aInv[] }

const r2 = (n: number) => Math.round(n * 100) / 100
function gen14(period: string): string {
  const m = Number(period.slice(0, 2)), y = Number(period.slice(2))
  const nm = m === 12 ? 1 : m + 1, ny = m === 12 ? y + 1 : y
  return `14-${String(nm).padStart(2, "0")}-${ny}`
}

// ── 2B ────────────────────────────────────────────────────────────────
function build2b(period: string, suppliers: Seed2bSupplier[]) {
  const b2b = suppliers.map((s) => ({
    ctin: s.ctin, trdnm: s.trdnm, supfildt: s.supfildt,
    inv: s.invoices.map((i) => {
      const cgst = i.cgst ?? 0, sgst = i.sgst ?? 0, igst = i.igst ?? 0, cess = i.cess ?? 0
      return {
        inum: i.inum, dt: i.dt, typ: "R", pos: s.ctin.slice(0, 2),
        val: r2(i.txval + cgst + sgst + igst + cess), txval: i.txval,
        cgst, sgst, igst, cess, itcavl: i.itcavl ?? "Y", imsStatus: i.imsStatus ?? "N",
      }
    }),
  }))
  const raw = { status_cd: "1", data: { chksum: `SEED-2B-${period}`, data: { rtnprd: period, gendt: gen14(period), version: "TEST", docdata: { b2b } } } }

  let supplier_count = 0, total_docs = 0, total_taxable = 0, total_cgst = 0, total_sgst = 0, total_igst = 0, total_cess = 0, itc_available = 0, itc_unavailable = 0
  for (const s of suppliers) {
    if (s.invoices.length) supplier_count++
    for (const i of s.invoices) {
      total_docs++
      total_taxable += i.txval
      const c = i.cgst ?? 0, sg = i.sgst ?? 0, ig = i.igst ?? 0, ce = i.cess ?? 0
      total_cgst += c; total_sgst += sg; total_igst += ig; total_cess += ce
      const tax = c + sg + ig + ce
      if ((i.itcavl ?? "Y") === "Y") itc_available += tax; else itc_unavailable += tax
    }
  }
  const rollup = {
    supplier_count, total_docs,
    total_taxable: r2(total_taxable), total_cgst: r2(total_cgst), total_sgst: r2(total_sgst),
    total_igst: r2(total_igst), total_cess: r2(total_cess),
    itc_available: r2(itc_available), itc_unavailable: r2(itc_unavailable),
  }
  return { raw, rollup }
}

// ── 2A ────────────────────────────────────────────────────────────────
function build2a(period: string, suppliers: Seed2aSupplier[]) {
  const b2b = suppliers.map((s) => ({
    ctin: s.ctin, fldtr1: s.fldtr1, cfs: s.cfs ?? "Y", cfs3b: "N", flprdr1: gen14(period),
    inv: s.invoices.map((i) => ({
      inum: i.inum, idt: i.idt, inv_typ: "R", pos: s.ctin.slice(0, 2),
      val: r2(i.txval + (i.iamt ?? 0) + (i.camt ?? 0) + (i.samt ?? 0) + (i.csamt ?? 0)),
      itms: [{ num: 1, itm_det: { rt: i.rt ?? 18, txval: i.txval, iamt: i.iamt ?? 0, camt: i.camt ?? 0, samt: i.samt ?? 0, csamt: i.csamt ?? 0 } }],
    })),
  }))
  const raw = { status_cd: "1", data: { b2b }, header: { test: true } }
  let supplier_count = 0, total_docs = 0, total_taxable = 0, total_cgst = 0, total_sgst = 0, total_igst = 0, total_cess = 0
  for (const s of suppliers) {
    if (s.invoices.length) supplier_count++
    for (const i of s.invoices) { total_docs++; total_taxable += i.txval; total_cgst += i.camt ?? 0; total_sgst += i.samt ?? 0; total_igst += i.iamt ?? 0; total_cess += i.csamt ?? 0 }
  }
  const total_tax = total_cgst + total_sgst + total_igst + total_cess
  return {
    raw,
    rollup: { supplier_count, total_docs, total_taxable: r2(total_taxable), total_cgst: r2(total_cgst), total_sgst: r2(total_sgst), total_igst: r2(total_igst), total_cess: r2(total_cess), total_tax: r2(total_tax) },
  }
}

// ── seed / clear ──────────────────────────────────────────────────────
export interface ReconSeedInput {
  gstin: string
  twob?: { period: string; suppliers: Seed2bSupplier[] }
  twoa?: { period: string; suppliers: Seed2aSupplier[] }
}

export async function seedReconTest(userId: string, input: ReconSeedInput): Promise<{ twob: number; twoa: number }> {
  const supabase = createServerClient()
  let twobDocs = 0, twoaDocs = 0

  if (input.twob) {
    const { raw, rollup } = build2b(input.twob.period, input.twob.suppliers)
    twobDocs = rollup.total_docs
    await supabase.from("gstr2b_snapshots").update({ is_current: false })
      .eq("user_id", userId).eq("gstin", input.gstin).eq("rtnprd", input.twob.period).eq("is_current", true)
    const { error } = await supabase.from("gstr2b_snapshots").insert({
      user_id: userId, gstin: input.gstin, rtnprd: input.twob.period,
      gendt: gen14(input.twob.period), chksum: `SEED-2B-${input.twob.period}`, version: "TEST",
      raw_payload: raw, ...rollup, status: "ready", is_current: true, fetched_at: new Date().toISOString(),
    })
    if (error) throw new Error(`seed 2B insert failed: ${error.message}`)
  }

  if (input.twoa) {
    const { raw, rollup } = build2a(input.twoa.period, input.twoa.suppliers)
    twoaDocs = rollup.total_docs
    const { data: existing } = await supabase.from("gstr2a_snapshots").select("id")
      .eq("user_id", userId).eq("gstin", input.gstin).eq("retperiod", input.twoa.period).maybeSingle()
    const row = { raw_payload: raw, ...rollup, fetched_at: new Date().toISOString() }
    if (existing) await supabase.from("gstr2a_snapshots").update(row).eq("id", existing.id)
    else {
      const { error } = await supabase.from("gstr2a_snapshots").insert({ user_id: userId, gstin: input.gstin, retperiod: input.twoa.period, ...row })
      if (error) throw new Error(`seed 2A insert failed: ${error.message}`)
    }
  }

  console.log(`[recon-seed] user=${userId} seeded 2B=${twobDocs} docs (${input.twob?.period}) 2A=${twoaDocs} docs (${input.twoa?.period})`)
  return { twob: twobDocs, twoa: twoaDocs }
}

/** Remove the test snapshots once the dataset run is done. */
export async function clearReconTest(userId: string, periods: { twob?: string; twoa?: string }): Promise<void> {
  const supabase = createServerClient()
  if (periods.twob) await supabase.from("gstr2b_snapshots").delete().eq("user_id", userId).eq("rtnprd", periods.twob)
  if (periods.twoa) await supabase.from("gstr2a_snapshots").delete().eq("user_id", userId).eq("retperiod", periods.twoa)
  console.log(`[recon-seed] cleared test periods 2B=${periods.twob ?? "-"} 2A=${periods.twoa ?? "-"} for user=${userId}`)
}
