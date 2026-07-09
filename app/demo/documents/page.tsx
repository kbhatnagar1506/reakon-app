// Demo · Documents
import DocumentsView from "../../dashboard/documents/DocumentsView"
import { demoDocs } from "@/lib/demo/data"

export const metadata = { title: "Documents (Demo)" }

export default function DemoDocumentsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <DocumentsView initialDocs={demoDocs} demo />
    </div>
  )
}
