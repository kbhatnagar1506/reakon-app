"use client"

import Link from "next/link"
import Image from "next/image"
import { usePathname, useRouter } from "next/navigation"
import { LayoutDashboard, FileText, Plus, LogOut, ShieldCheck, Landmark } from "lucide-react"

const NAV = [
  { href: "/dashboard",            label: "Overview",     icon: LayoutDashboard },
  { href: "/dashboard/gst",        label: "My GST",       icon: Landmark },
  { href: "/dashboard/credit",     label: "ITC Tracking", icon: ShieldCheck },
  { href: "/dashboard/documents",  label: "Documents",    icon: FileText },
  { href: "/dashboard/connectors", label: "Connectors",   icon: Plus },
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
      <div
        className="w-52 h-full rounded-2xl flex flex-col overflow-hidden shadow-xl shadow-black/25"
        style={{ background: "linear-gradient(180deg, #0d0d0d 0%, #000000 100%)" }}
      >
        {/* Logo — faint brand glow gives it presence */}
        <div className="relative px-5 py-6">
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ background: "radial-gradient(130px 70px at 28% 50%, rgba(16,185,129,0.10), transparent 70%)" }}
          />
          <Image src="/reakon-logo-white.png" alt="Reakon" width={110} height={32} className="relative object-contain" />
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
                style={active ? { backgroundColor: "#171717", borderColor: "#262626" } : undefined}
                className={`relative flex items-center gap-2.5 pl-4 pr-3 py-2.5 rounded-xl text-sm font-medium border transition-all ${
                  active
                    ? "text-white border shadow-sm"
                    : "border-transparent text-zinc-400 hover:text-white hover:bg-[#141414]"
                }`}
              >
                {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-emerald-500" />}
                <Icon className={`w-4 h-4 flex-shrink-0 ${active ? "text-emerald-400" : ""}`} />
                {label}
              </Link>
            )
          })}
        </nav>

        {/* User block — anchored in its own subtle container */}
        <div
          className="px-3 py-4 space-y-3 border-t border-[#1f1f1f]"
          style={{ backgroundColor: "#0f0f0f" }}
        >
          <div className="px-3">
            {user.name && (
              <p className="text-sm font-medium text-white truncate">{user.name}</p>
            )}
            {user.phone && (
              <p className="text-xs text-zinc-500 mt-0.5">+91 {user.phone}</p>
            )}
            {user.role && (
              <p className="text-xs text-zinc-600 mt-0.5 capitalize">{user.role.replace("_", " ")}</p>
            )}
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-zinc-400 hover:text-white hover:bg-[#141414] rounded-xl transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            Log out
          </button>
        </div>
      </div>
    </aside>
  )
}
