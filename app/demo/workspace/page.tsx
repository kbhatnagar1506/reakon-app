// Public "Reakon Sheets" demo — the always-demo counterpart of /workspace (the owner's
// own GST data as a spreadsheet workspace). Full-screen by design (no sidebar), so it
// sits OUTSIDE app/demo/(shell). Reuses the CA client-workspace view in owner mode with
// synthetic data, so it's embeddable on the marketing site and never authenticates.

import CaClientDetailView from "@/app/ca/client/[id]/CaClientDetailView"
import { DEMO_CLIENT_DETAIL } from "@/app/ca/client/[id]/demo-detail"

export const metadata = { title: "Reakon Sheets (Demo)" }

export default function DemoWorkspacePage() {
  return (
    <CaClientDetailView
      detail={DEMO_CLIENT_DETAIL}
      isDemo
      assistantMode="owner"
      backHref="/demo"
      backLabel="Dashboard"
    />
  )
}
