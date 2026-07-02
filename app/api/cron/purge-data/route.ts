export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase/server"
import { deleteDocumentObject } from "@/lib/storage"

// Protected with a secret header — set CRON_SECRET in env, pass as Authorization: Bearer <secret>
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? ""
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const supabase = createServerClient()
  const now = new Date().toISOString()
  const report: Record<string, number> = {}

  // 1. Purge Storage objects for documents past retain_until or soft-deleted
  const { data: staleDocuments } = await supabase
    .from("documents")
    .select("id")
    .is("storage_deleted_at", null)
    .or(`retain_until.lt.${now},deleted_at.not.is.null`)

  let docsDeleted = 0
  for (const doc of staleDocuments ?? []) {
    try {
      await deleteDocumentObject(doc.id)
      docsDeleted++
    } catch (e) {
      console.error("[cron/purge-data] deleteDocumentObject", doc.id, e)
    }
  }
  report.stale_document_objects_deleted = docsDeleted

  // 2. Hard-delete documents where storage is confirmed gone (guard trigger allows it)
  //    RESOLVED 2026-07-03: purge_confirmed_deleted_documents() created by migration
  //    (purge_phase_rpcs). It is the PURGE-phase counterpart to the REQUEST-phase
  //    request_document_erasure(uuid) — verified via Supabase MCP that the latter
  //    only soft-deletes one doc by id, so this needed creating, not swapping.
  //    Deletes documents rows where storage_deleted_at is set (the only condition
  //    guard_document_delete() permits) and returns the count.
  const errors: string[] = []
  const { data: docPurge, error: docDeleteErr } = await supabase.rpc("purge_confirmed_deleted_documents")
  if (docDeleteErr) {
    console.error("[cron/purge-data] purge_confirmed_deleted_documents FAILED:", docDeleteErr.message)
    errors.push(`purge_confirmed_deleted_documents: ${docDeleteErr.message}`)
    report.document_rows_hard_deleted = 0
  } else {
    report.document_rows_hard_deleted = typeof docPurge === "number" ? docPurge : 0
  }

  // 3. DPDP user erasure: users soft-deleted with no remaining retained documents
  const { data: deletedUsers } = await supabase
    .from("users")
    .select("id")
    .not("deleted_at", "is", null)

  let usersErased = 0
  for (const u of deletedUsers ?? []) {
    // Check if any documents still need to be retained
    const { count: retainedCount } = await supabase
      .from("documents")
      .select("id", { count: "exact", head: true })
      .eq("user_id", u.id)
      .is("deleted_at", null)
      .gt("retain_until", now)

    if ((retainedCount ?? 0) > 0) continue

    // RESOLVED 2026-07-03: hard_delete_user(p_user_id) created by migration
    // (purge_phase_rpcs). PURGE-phase counterpart to request_user_erasure(uuid) —
    // verified via MCP that request_user_erasure only soft-deletes + re-anchors
    // retain_until +7y (which would BLOCK purge), so this needed creating, not
    // swapping. Deletes the users row; FK cascade removes all user-scoped tables.
    const { error: userDelErr } = await supabase.rpc("hard_delete_user", { p_user_id: u.id })
    if (userDelErr) {
      console.error("[cron/purge-data] hard_delete_user FAILED", u.id, userDelErr.message)
      errors.push(`hard_delete_user(${u.id}): ${userDelErr.message}`)
    } else {
      usersErased++
    }
  }
  report.users_hard_deleted = usersErased

  // Loud failure: DPDP erasure is a compliance obligation — a broken step must
  // fail the cron (non-zero exit in the scheduler log), not report ok:true.
  if (errors.length) {
    return NextResponse.json({ ok: false, report, errors }, { status: 500 })
  }
  return NextResponse.json({ ok: true, report })
}
