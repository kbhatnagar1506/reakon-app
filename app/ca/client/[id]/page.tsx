// CA → one client's full GST workspace. A signed-in CA sees the LIVE detail for a
// client they're linked to (getCaClientDetail enforces the active link — a CA can't
// open a client that isn't theirs); everyone else sees the demo detail.

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { getSession, IDLE_TIMEOUT_MINUTES } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { getCaClientDetail } from "@/lib/ca/portal"
import CaClientDetailView from "./CaClientDetailView"
import IdleTimeout from "@/app/dashboard/_components/IdleTimeout"
import { DEMO_CLIENT_DETAIL } from "./demo-detail"

export const dynamic = "force-dynamic"

export const metadata = { title: "Client Workspace" }

export default async function CaClientPage({ params }: { params: Promise<{ id: string }> }) {
  // Independent Next.js framework primitives — resolve together, not back-to-back.
  const [{ id }, cookieStore] = await Promise.all([params, cookies()])
  const token = cookieStore.get("reakon_session")?.value
  if (token) {
    const session = await getSession(token)
    if (session) {
      const supabase = createServerClient()
      const { data: user } = await supabase.from("users").select("role").eq("id", session.user_id).maybeSingle()
      if (user?.role === "ca") {
        const detail = await getCaClientDetail(session.user_id, id)
        if (!detail) redirect("/ca")   // not this CA's client
        // Idle auto-logout only for a signed-in CA — never on the public demo below.
        return (
          <>
            <IdleTimeout idleMinutes={IDLE_TIMEOUT_MINUTES} />
            <CaClientDetailView detail={detail} isDemo={false} />
          </>
        )
      }
    }
  }
  // Public sales demo.
  return <CaClientDetailView detail={DEMO_CLIENT_DETAIL} isDemo />
}
