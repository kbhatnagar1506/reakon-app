// Public CA-console demo — the ALWAYS-demo counterpart of /ca, with a stable URL
// the marketing site can iframe. Unlike /ca (which serves a signed-in CA their real
// book and therefore stays un-embeddable), this route never authenticates and never
// touches real data, so it's safe to frame on reakon.in (see next.config.mjs).
//
// Standalone by design: it sits OUTSIDE app/demo/(shell), so it does NOT get the
// owner-dashboard sidebar the other /demo pages wear — the CA console is its own
// full-screen surface.

import CaConsoleView from "@/app/ca/CaConsoleView"
import { DEMO_CA, DEMO_CLIENTS } from "@/app/ca/demo-data"

export const metadata = { title: "CA Portal (Demo)" }

export default function DemoCaPage() {
  // clientBasePath keeps the drill-in links inside /demo/* so an embedded demo never
  // navigates the iframe out to the (un-embeddable) real /ca.
  return <CaConsoleView clients={DEMO_CLIENTS} ca={DEMO_CA} isDemo pending={[]} clientBasePath="/demo/ca" />
}
