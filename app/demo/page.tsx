// Demo · Overview
import ItcOverviewSection from "../dashboard/ItcOverviewSection"
import { demoOverview } from "@/lib/demo/data"

export default function DemoOverviewPage() {
  return (
    <div className="p-8 max-w-4xl">
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Overview</h1>
      <ItcOverviewSection initial={demoOverview} demo basePath="/demo" />
    </div>
  )
}
