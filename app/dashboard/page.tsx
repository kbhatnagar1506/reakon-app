export const runtime = "nodejs"

import { cookies } from "next/headers"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"

export default async function DashboardPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get("reakon_session")?.value!
  const session = await getSession(token)

  const supabase = createServerClient()
  const { data: user } = await supabase
    .from("users")
    .select("phone, email, name, role")
    .eq("id", session!.user_id)
    .single()

  return (
    <div className="p-8 max-w-xl">
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Overview</h1>

      <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
        {user?.name && (
          <div className="flex justify-between items-center px-5 py-3.5 text-sm">
            <span className="text-gray-500">Name</span>
            <span className="font-medium text-gray-900">{user.name}</span>
          </div>
        )}
        {user?.phone && (
          <div className="flex justify-between items-center px-5 py-3.5 text-sm">
            <span className="text-gray-500">WhatsApp</span>
            <span className="font-medium text-gray-900">+91 {user.phone}</span>
          </div>
        )}
        {user?.email && (
          <div className="flex justify-between items-center px-5 py-3.5 text-sm">
            <span className="text-gray-500">Email</span>
            <span className="font-medium text-gray-900">{user.email}</span>
          </div>
        )}
        <div className="flex justify-between items-center px-5 py-3.5 text-sm">
          <span className="text-gray-500">Role</span>
          <span className="font-medium text-gray-900 capitalize">{user?.role?.replace("_", " ")}</span>
        </div>
      </div>

      <div className="mt-6 bg-gray-50 border border-gray-200 rounded-xl px-5 py-4">
        <p className="text-sm text-gray-500 leading-relaxed">
          Forward bills and invoices to your Reakon WhatsApp number to start protecting your GST credit.
        </p>
      </div>
    </div>
  )
}
