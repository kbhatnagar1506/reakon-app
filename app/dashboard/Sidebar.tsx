"use client"

import Link from "next/link"
import Image from "next/image"
import { usePathname, useRouter } from "next/navigation"
import { LayoutDashboard, FileText, Plug, LogOut, ShieldCheck, Landmark } from "lucide-react"

const NAV = [
  { href: "/dashboard",            label: "Overview",     icon: LayoutDashboard },
  { href: "/dashboard/gst",        label: "My GST",       icon: Landmark },
  { href: "/dashboard/credit",     label: "ITC Tracking", icon: ShieldCheck },
  { href: "/dashboard/documents",  label: "Documents",    icon: FileText },
  { href: "/dashboard/connectors", label: "Connectors",   icon: Plug },
]

type User = { phone: string | null; name: string | null; role: string | null }

export default function Sidebar({ user }: { user: User }) {
  const pathname = usePathname()
  const router = useRouter()

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" })
    router.push("/")
  }

  return (
    <aside className="sticky top-0 h-screen p-3 flex-shrink-0">
      <div className="w-52 h-full bg-black rounded-2xl flex flex-col overflow-hidden shadow-xl shadow-black/20">
        {/* Logo */}
        <div className="px-5 py-5">
          <Image src="/reakon-logo-white.png" alt="Reakon" width={110} height={32} className="object-contain" />
        </div>

        {/* Nav */}
        <nav className="flex-1 px-3 py-2 space-y-1">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(href)
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? "bg-white text-black shadow-sm"
                    : "text-white/55 hover:text-white hover:bg-white/10"
                }`}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                {label}
              </Link>
            )
          })}
        </nav>

        {/* User info + logout */}
        <div className="px-3 py-4 border-t border-white/10 space-y-3">
          <div className="px-3">
            {user.name && (
              <p className="text-sm font-medium text-white truncate">{user.name}</p>
            )}
            {user.phone && (
              <p className="text-xs text-white/45 mt-0.5">+91 {user.phone}</p>
            )}
            {user.role && (
              <p className="text-xs text-white/30 mt-0.5 capitalize">{user.role.replace("_", " ")}</p>
            )}
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-white/50 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            Log out
          </button>
        </div>
      </div>
    </aside>
  )
}
