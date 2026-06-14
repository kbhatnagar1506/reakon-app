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
  //    The transaction GUC reakon.allow_document_delete is set per-row via RPC.
  //    For simplicity here we call a SQL function that sets the GUC + deletes in one txn.
  const { error: docDeleteErr, count: docCount } = await supabase.rpc("purge_confirmed_deleted_documents")
  if (docDeleteErr) console.error("[cron/purge-data] purge_confirmed_deleted_documents:", docDeleteErr)
  report.document_rows_hard_deleted = docCount ?? 0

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

    // Safe to hard-delete user (CASCADE removes sessions, consents, messages, documents)
    const { error: userDelErr } = await supabase.rpc("hard_delete_user", { p_user_id: u.id })
    if (userDelErr) {
      console.error("[cron/purge-data] hard_delete_user", u.id, userDelErr)
    } else {
      usersErased++
    }
  }
  report.users_hard_deleted = usersErased

  return NextResponse.json({ ok: true, report })
}
