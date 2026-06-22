// Public, no-login demo shell — embeddable as an iframe on the landing page.
// Renders the real dashboard chrome with sample data and zero auth / DB access.

import Sidebar from "../dashboard/Sidebar"
import AccountMenu from "../dashboard/AccountMenu"
import { demoUser } from "@/lib/demo/data"

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen font-sans" style={{ backgroundColor: "#fafafa" }}>
      <Sidebar user={demoUser} basePath="/demo" demo />
      <div
        className="flex-1 min-w-0 overflow-auto"
        style={{ background: "radial-gradient(720px 340px at 100% 0%, rgba(16,185,129,0.05), transparent 60%), linear-gradient(180deg, #fafafa 0%, #ffffff 55%)" }}
      >
        {children}
      </div>
      <AccountMenu user={demoUser} demo />
    </div>
  )
}
