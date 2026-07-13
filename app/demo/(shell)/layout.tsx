// Public, no-login demo shell — embeddable as an iframe on the landing page.
// Renders the real dashboard chrome with sample data and zero auth / DB access.

import Sidebar from "@/app/dashboard/Sidebar"
import { ToastProvider } from "@/app/dashboard/_components/Toast"
import { demoUser } from "@/lib/demo/data"
import AssistantDock from "@/app/_components/AssistantDock"

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <div className="flex min-h-screen font-sans" style={{ backgroundColor: "#fafafa" }}>
        <Sidebar user={demoUser} basePath="/demo" demo />
        <div
          className="flex-1 min-w-0 overflow-auto pt-14 lg:pt-0"
          style={{ background: "radial-gradient(720px 340px at 100% 0%, rgba(16,185,129,0.05), transparent 60%), linear-gradient(180deg, #fafafa 0%, #ffffff 55%)" }}
        >
          {children}
        </div>
      </div>
      <AssistantDock mode="owner" demo />
    </ToastProvider>
  )
}
