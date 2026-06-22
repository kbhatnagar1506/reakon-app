// Demo · Documents
import DocumentsView from "../../dashboard/documents/DocumentsView"
import { demoDocs } from "@/lib/demo/data"

export default function DemoDocumentsPage() {
  return (
    <div className="p-8 max-w-6xl">
      <DocumentsView initialDocs={demoDocs} demo />
    </div>
  )
}
