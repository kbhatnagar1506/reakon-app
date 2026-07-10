// Demo · Deadlines
import DeadlinesView from "@/app/dashboard/deadlines/DeadlinesView"
import { demoDeadlines } from "@/lib/demo/data"
import { Reveal } from "@/app/dashboard/_components/ui"

export const metadata = { title: "Deadlines (Demo)" }

export default function DemoDeadlinesPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl">
      <Reveal>
        <h1 className="text-2xl font-semibold text-gray-900">Deadlines</h1>
        <p className="mt-1 text-sm text-gray-500">
          Every GST clock you&apos;re running against — filings, IMS, ITC limits and payments — sorted by date.
        </p>
      </Reveal>
      <div className="mt-6">
        <DeadlinesView view={demoDeadlines} />
      </div>
    </div>
  )
}
