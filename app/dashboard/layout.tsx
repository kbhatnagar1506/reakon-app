export const runtime = "nodejs"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import Sidebar from "./Sidebar"
import { ToastProvider } from "./_components/Toast"
import AssistantDock from "@/app/_components/AssistantDock"

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value
  if (!token) redirect("/")

  const session = await getSession(token)
  if (!session) redirect("/")

  const supabase = createServerClient()
  const { data: user } = await supabase
    .from("users")
    .select("phone, name, email, role")
    .eq("id", session.user_id)
    .single()

  if (!user) redirect("/")

  // A CA belongs in the CA console, not the business-owner dashboard.
  if (user.role === "ca") redirect("/ca")

  return (
    <ToastProvider>
      <div className="flex min-h-screen font-sans" style={{ backgroundColor: "#fafafa" }}>
        <Sidebar user={user} />
        <div
          className="flex-1 min-w-0 overflow-auto pt-14 lg:pt-0"
          style={{ background: "radial-gradient(720px 340px at 100% 0%, rgba(16,185,129,0.05), transparent 60%), linear-gradient(180deg, #fafafa 0%, #ffffff 55%)" }}
        >
          {children}
        </div>
        {/* Reakon AI — footer assistant; any [data-ai-ref] element (e.g. stat tiles)
            becomes a click-to-reference context chip. Read-only agent. */}
        <AssistantDock mode="owner" />
      </div>
    </ToastProvider>
  )
}
