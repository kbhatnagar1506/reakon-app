import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
import LogoutButton from "./LogoutButton"
import DocumentsSection from "./DocumentsSection"

export const runtime = "nodejs"

export default async function DashboardPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value
  if (!token) redirect("/")

  const session = await getSession(token)
  if (!session) redirect("/")

  const supabase = createServerClient()
  const { data: user } = await supabase
    .from("users")
    .select("id, phone, email, name, role")
    .eq("id", session.user_id)
    .single()

  if (!user) redirect("/")

  return (
    <div className="min-h-screen bg-white flex flex-col items-center justify-center p-8 font-sans">
      <div className="w-full max-w-md space-y-8">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">Welcome to Reakon</h1>
          <p className="text-gray-500 mt-2">Your GST ITC protection dashboard.</p>
        </div>

        <div className="border border-gray-200 rounded-xl p-6 space-y-3">
          {user.name && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-500">Name</span>
              <span className="font-medium">{user.name}</span>
            </div>
          )}
          {user.phone && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-500">Phone</span>
              <span className="font-medium">+91 {user.phone}</span>
            </div>
          )}
          {user.email && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-500">Email</span>
              <span className="font-medium">{user.email}</span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-gray-500">Role</span>
            <span className="font-medium capitalize">{user.role?.replace("_", " ")}</span>
          </div>
        </div>

        <div className="bg-gray-50 border border-gray-200 rounded-xl p-6">
          <p className="text-sm text-gray-600 leading-relaxed">
            Forward bills and invoices to your Reakon WhatsApp number to start protecting your GST credit.
          </p>
        </div>

        <DocumentsSection />

        <LogoutButton />
      </div>
    </div>
  )
}
