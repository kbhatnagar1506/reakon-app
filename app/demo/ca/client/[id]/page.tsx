// Public CA client-workspace demo — the always-demo counterpart of /ca/client/[id].
// Ignores the [id] entirely (there's only one demo client) and always renders the
// synthetic detail, so it's embeddable on the marketing site. The "Book" back-link
// points at the demo console so an embedded demo never navigates out to the real /ca.

import CaClientDetailView from "@/app/ca/client/[id]/CaClientDetailView"
import { DEMO_CLIENT_DETAIL } from "@/app/ca/client/[id]/demo-detail"

export const metadata = { title: "Client Workspace (Demo)" }

export default function DemoCaClientPage() {
  return <CaClientDetailView detail={DEMO_CLIENT_DETAIL} isDemo backHref="/demo/ca" backLabel="Book" />
}
