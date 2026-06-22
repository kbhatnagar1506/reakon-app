"use client"

import { useState, useRef, useEffect } from "react"
import { useRouter } from "next/navigation"
import { LogOut, Mail, Phone, Briefcase } from "lucide-react"

type Props = {
  user: { name: string | null; phone: string | null; email: string | null; role: string | null }
  demo?: boolean
}

export default function AccountMenu({ user, demo = false }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const router = useRouter()

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", handleClick)
    return () => document.removeEventListener("mousedown", handleClick)
  }, [])

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" })
    router.push("/")
  }

  const initials = user.name
    ? user.name.split(" ").filter(Boolean).map((n) => n[0]).join("").slice(0, 2).toUpperCase()
    : "U"

  return (
    <div ref={ref} className="fixed top-4 right-4 z-40">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Account"
        className="w-9 h-9 rounded-full bg-black text-white text-sm font-semibold flex items-center justify-center hover:bg-gray-800 transition-colors shadow-lg ring-2 ring-white"
      >
        {initials}
      </button>

      {open && (
        <div className="absolute right-0 top-11 w-68 bg-white rounded-xl border border-gray-200 shadow-xl overflow-hidden" style={{ width: 272 }}>
          {/* Avatar + name header */}
          <div className="px-4 py-4 bg-black text-white">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center text-sm font-semibold flex-shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                {user.name && <p className="font-semibold truncate">{user.name}</p>}
                {user.role && (
                  <p className="text-xs text-white/50 capitalize mt-0.5">{user.role.replace(/_/g, " ")}</p>
                )}
              </div>
            </div>
          </div>

          {/* Details */}
          <div className="px-4 py-3 space-y-2.5">
            {user.phone && (
              <div className="flex items-center gap-3 text-sm">
                <Phone className="w-4 h-4 text-gray-400 flex-shrink-0" />
                <span className="text-gray-700">+91 {user.phone}</span>
              </div>
            )}
            {user.email && (
              <div className="flex items-center gap-3 text-sm">
                <Mail className="w-4 h-4 text-gray-400 flex-shrink-0" />
                <span className="text-gray-700 truncate">{user.email}</span>
              </div>
            )}
            {user.role && (
              <div className="flex items-center gap-3 text-sm">
                <Briefcase className="w-4 h-4 text-gray-400 flex-shrink-0" />
                <span className="text-gray-700 capitalize">{user.role.replace(/_/g, " ")}</span>
              </div>
            )}
          </div>

          <div className="border-t border-gray-100 px-2 py-1.5">
            {demo ? (
              <div className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-gray-400">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                Live demo — sample data
              </div>
            ) : (
              <button
                onClick={handleLogout}
                className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-lg transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Log out
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
