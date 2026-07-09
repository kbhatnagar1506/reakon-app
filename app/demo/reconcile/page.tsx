// Demo · Reconciliation
import ReconcileView from "../../dashboard/reconcile/ReconcileView"
import { demoReconcile } from "@/lib/demo/data"

export const metadata = { title: "Reconciliation (Demo)" }

export default function DemoReconcilePage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
      <ReconcileView view={demoReconcile} demo />
    </div>
  )
}
