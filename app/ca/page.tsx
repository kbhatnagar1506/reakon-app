// CA console route. A signed-in CA (users.role='ca') sees their LIVE portfolio
// (lib/ca/portal); everyone else sees the public sales demo. The interactive sheet
// lives in CaConsoleView (client); this server component just resolves the data.

import { cookies } from "next/headers"
import { getSession, IDLE_TIMEOUT_MINUTES } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import { getOrCreateCaProfile, getCaPortfolio, getCaPendingRequests, type CaInfo } from "@/lib/ca/portal"
import CaConsoleView from "./CaConsoleView"
import IdleTimeout from "@/app/dashboard/_components/IdleTimeout"
import { DEMO_CA, DEMO_CLIENTS } from "./demo-data"

export const dynamic = "force-dynamic"
export const metadata = { title: "CA Portal" }

export default async function CaPage() {
  const token = (await cookies()).get("reakon_session")?.value
  if (token) {
    const session = await getSession(token)
    if (session) {
      const supabase = createServerClient()
      const { data: user } = await supabase
        .from("users").select("role, name, legal_name").eq("id", session.user_id).maybeSingle()
      if (user?.role === "ca") {
        const name = (user.name as string) || (user.legal_name as string) || ""
        const [profile, clients, pending] = await Promise.all([
          getOrCreateCaProfile(session.user_id, name || undefined),
          getCaPortfolio(session.user_id),
          getCaPendingRequests(session.user_id),
        ])
        const ca: CaInfo = profile ?? { firm: name || "Your firm", name, code: "—" }
        // Idle auto-logout only for a signed-in CA — never on the public demo below.
        return (
          <>
            <IdleTimeout idleMinutes={IDLE_TIMEOUT_MINUTES} />
            <CaConsoleView clients={clients} ca={ca} isDemo={false} pending={pending} />
          </>
        )
      }
    }
  }
  // Public sales demo (not a signed-in CA).
  return <CaConsoleView clients={DEMO_CLIENTS} ca={DEMO_CA} isDemo pending={[]} />
}
