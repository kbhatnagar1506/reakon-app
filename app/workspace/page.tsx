// The business owner's OWN data as the beautiful spreadsheet workspace — the
// "Switch to Excel view" surface. Full-screen (top-level route, no sidebar), reusing
// the exact CA client workspace UI but pointed at the owner's own GST data.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const metadata = { title: "Reakon Sheets" }

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { getSession, IDLE_TIMEOUT_MINUTES } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { getOwnerWorkspace } from "@/lib/ca/portal"
import { getConnectionView } from "@/lib/gst/auth"
import CaClientDetailView from "@/app/ca/client/[id]/CaClientDetailView"
import IdleTimeout from "@/app/dashboard/_components/IdleTimeout"

export default async function WorkspacePage() {
  const token = (await cookies()).get("reakon_session")?.value
  if (!token) redirect("/")
  const session = await getSession(token)
  if (!session) redirect("/")

  const supabase = createServerClient()
  const { data: user } = await supabase.from("users").select("role").eq("id", session.user_id).maybeSingle()
  if (!user) redirect("/")
  if (user.role === "ca") redirect("/ca") // CAs have their own console

  // Neither depends on the other's result — run together instead of back-to-back.
  const [detail, conn] = await Promise.all([
    getOwnerWorkspace(session.user_id),
    getConnectionView(session.user_id).catch(() => null),
  ])
  if (!detail) redirect("/dashboard")
  const noGstConnection = conn?.status !== "active"

  // Owner variant: back to the dashboard, Reakon AI answers about the owner's own data.
  return (
    <>
      <IdleTimeout idleMinutes={IDLE_TIMEOUT_MINUTES} />
      <CaClientDetailView
        detail={detail}
        isDemo={false}
        backHref="/dashboard"
        backLabel="Dashboard"
        assistantMode="owner"
        noGstConnection={noGstConnection}
      />
    </>
  )
}
