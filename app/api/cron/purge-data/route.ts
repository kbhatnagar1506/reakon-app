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
  //    ⚠️ AUDIT 2026-07-03: this RPC does NOT exist in the DB (the search_path
  //    hardening pass enumerated every public function — it isn't there; the DB has
  //    request_document_erasure(uuid) instead). This call has been failing PGRST202
  //    on every run and was previously swallowed. Now surfaced loudly. Fix requires
  //    verifying request_document_erasure's semantics via the Supabase MCP, then
  //    either swapping the call or creating this function by migration.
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

    // ⚠️ AUDIT 2026-07-03: hard_delete_user does NOT exist either (the DB has
    // request_user_erasure(uuid)). Failing loudly now — DPDP erasure was silently
    // broken. Same follow-up as step 2: verify + swap or create by migration.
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
