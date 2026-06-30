// Demo · 2A Live
import Gstr2aView from "../../dashboard/2a/Gstr2aView"
import { demo2a } from "@/lib/demo/data"

export default function Demo2aPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <Gstr2aView data={demo2a} demo />
    </div>
  )
}
