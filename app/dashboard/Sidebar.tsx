"use client"

import Link from "next/link"
import Image from "next/image"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { LayoutDashboard, FileText, Plus, LogOut, ShieldCheck, Landmark, Inbox, Radar, GitCompareArrows, Store, Settings, Menu, X, CalendarClock, Table2 } from "lucide-react"

const NAV = [
  { suffix: "",            label: "Overview",       icon: LayoutDashboard },
  { suffix: "/deadlines",  label: "Deadlines",      icon: CalendarClock },
  { suffix: "/gst",        label: "My GST",         icon: Landmark },
  { suffix: "/ims",        label: "IMS",            icon: Inbox },
  { suffix: "/2a",         label: "2A Live",        icon: Radar },
  { suffix: "/reconcile",  label: "Reconciliation", icon: GitCompareArrows },
  { suffix: "/vendors",    label: "Vendors",        icon: Store },
  { suffix: "/credit",     label: "ITC Tracking",   icon: ShieldCheck },
  { suffix: "/documents",  label: "Documents",      icon: FileText },
  { suffix: "/connectors", label: "Connectors",     icon: Plus },
]

/** Join class fragments, dropping falsy ones. */
function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ")
}

type User = { phone: string | null; name: string | null; role: string | null }

export default function Sidebar({ user, basePath = "/dashboard", demo = false }: {
  user: User; basePath?: string; demo?: boolean
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [open, setOpen] = useState(false)

  // Auto-close the drawer on any route change (covers every nav Link + settings).
  useEffect(() => {
    setOpen(false)
  }, [pathname])

  // Close on Escape, and lock body scroll while the drawer is open (mobile only;
  // the listener is harmless on desktop where the drawer is never opened).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    document.body.style.overflow = open ? "hidden" : ""
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = ""
    }
  }, [open])

  async function handleLogout() {
    setOpen(false)
    await fetch("/api/auth/logout", { method: "POST" })
    router.push("/")
  }

  return (
    <>
      {/* (A) MOBILE TOP BAR — persistent chrome below lg; gives the drawer its trigger.
          Each layout's content wrapper carries `pt-14 lg:pt-0` to clear this bar. */}
      <header className="lg:hidden fixed top-0 left-0 right-0 z-30 flex items-center gap-3 h-14 px-4 border-b border-gray-100 bg-white/90 backdrop-blur">
        <button
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          className="flex h-10 w-10 -ml-1 items-center justify-center rounded-lg text-gray-700 hover:bg-gray-100"
        >
          <Menu className="h-5 w-5" />
        </button>
        <Image src="/reakon-logo-black.png" alt="Reakon" width={110} height={32} className="h-8 w-auto object-contain" />
      </header>

      {/* (B) SCRIM — dims the page behind the open drawer; tap to close. Mobile only. */}
      <div
        onClick={() => setOpen(false)}
        aria-hidden
        className={cx(
          "fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity duration-200 lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      {/* (C) THE PANEL — sticky always-visible sidebar at lg+ (unchanged), off-canvas
          slide-in drawer below lg. The lg:* variants restore the exact desktop layout. */}
      <aside
        role={open ? "dialog" : undefined}
        aria-modal={open || undefined}
        className={cx(
          "fixed inset-y-0 left-0 z-50 w-[17rem] max-w-[82vw] p-3 transition-transform duration-300 ease-out motion-reduce:transition-none",
          "lg:sticky lg:top-0 lg:h-screen lg:z-auto lg:w-auto lg:max-w-none lg:p-3 lg:flex-shrink-0 lg:translate-x-0 lg:transition-none",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div
          className="relative w-full h-full lg:w-52 rounded-2xl flex flex-col overflow-hidden shadow-xl shadow-black/25"
          style={{ background: "linear-gradient(180deg, #0d0d0d 0%, #000000 100%)" }}
        >
          {/* (D) Close affordance — only inside the mobile drawer; scrim + link taps also close. */}
          <button
            onClick={() => setOpen(false)}
            aria-label="Close menu"
            className="lg:hidden absolute top-4 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-[#171717]"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Logo — faint brand glow gives it presence */}
          <div className="relative px-5 py-6">
            <div
              className="absolute inset-0 pointer-events-none"
              style={{ background: "radial-gradient(130px 70px at 28% 50%, rgba(16,185,129,0.10), transparent 70%)" }}
            />
            <Image src="/reakon-logo-white.png" alt="Reakon" width={110} height={32} className="relative object-contain" />
          </div>

          {/* Nav */}
          <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-1">
            {NAV.map(({ suffix, label, icon: Icon }) => {
              const href = `${basePath}${suffix}`
              const active = suffix === ""
                ? pathname === basePath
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

          {/* Switch to Excel view — the owner's full data as the spreadsheet workspace.
              In the demo this points at the synthetic /demo/workspace (full-screen). */}
          <div className="px-3 pb-1">
            <Link
              href={demo ? "/demo/workspace" : "/workspace"}
              className="flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white transition-all hover:bg-white/10 hover:border-white/40"
            >
              <Table2 className="h-4 w-4 flex-shrink-0" />
              Reakon Sheets
            </Link>
          </div>

          {/* User block — anchored in its own subtle container */}
          <div
            className="px-3 py-4 space-y-3 border-t border-[#1f1f1f]"
            style={{ backgroundColor: "#0f0f0f" }}
          >
            {demo ? (
              <Link
                href={`${basePath}/settings`}
                className={`group flex items-center gap-2 rounded-xl px-3 py-2 transition-colors ${
                  pathname.startsWith(`${basePath}/settings`) ? "bg-[#171717]" : "hover:bg-[#141414]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  {user.name && (
                    <p className="truncate text-sm font-medium text-white">{user.name}</p>
                  )}
                  {user.role && (
                    <p className="mt-0.5 text-xs capitalize text-zinc-600">{user.role.replace("_", " ")}</p>
                  )}
                </div>
                <Settings className="h-4 w-4 flex-shrink-0 text-zinc-600 transition-colors group-hover:text-zinc-300" />
              </Link>
            ) : (
              <Link
                href={`${basePath}/settings`}
                className={`group flex items-center gap-2 rounded-xl px-3 py-2 transition-colors ${
                  pathname.startsWith(`${basePath}/settings`) ? "bg-[#171717]" : "hover:bg-[#141414]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  {user.name && (
                    <p className="truncate text-sm font-medium text-white">{user.name}</p>
                  )}
                  {user.role && (
                    <p className="mt-0.5 text-xs capitalize text-zinc-600">{user.role.replace("_", " ")}</p>
                  )}
                </div>
                <Settings className="h-4 w-4 flex-shrink-0 text-zinc-600 transition-colors group-hover:text-zinc-300" />
              </Link>
            )}
            {demo ? (
              <div className="flex items-center gap-2 px-3 py-2 text-xs text-zinc-500">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                You&apos;re viewing a live demo
              </div>
            ) : (
              <button
                onClick={handleLogout}
                className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-zinc-400 hover:text-white hover:bg-[#141414] rounded-xl transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 flex-shrink-0" />
                Log out
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  )
}
