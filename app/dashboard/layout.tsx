export const runtime = "nodejs"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import Sidebar from "./Sidebar"
import AccountMenu from "./AccountMenu"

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

  return (
    <div className="flex min-h-screen bg-gray-50 font-sans">
      <Sidebar user={user} />
      <div className="flex-1 min-w-0 overflow-auto">
        {children}
      </div>
      <AccountMenu user={user} />
    </div>
  )
}
