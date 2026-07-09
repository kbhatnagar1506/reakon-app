export const runtime = "nodejs"

import { cookies } from "next/headers"
import { getSession } from "@/lib/session"
import { getUserDocuments } from "@/lib/documents"
import DocumentsView from "./DocumentsView"

export const metadata = { title: "Documents" }

export default async function DocumentsPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  const docs = await getUserDocuments(session!.user_id).catch(() => [])

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <DocumentsView initialDocs={docs} />
    </div>
  )
}
