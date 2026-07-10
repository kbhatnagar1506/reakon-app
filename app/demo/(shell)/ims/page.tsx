// Demo · IMS
import ImsView from "@/app/dashboard/ims/ImsView"
import { demoImsInbox } from "@/lib/demo/data"

export const metadata = { title: "IMS (Demo)" }

export default function DemoImsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <ImsView inbox={demoImsInbox} demo />
    </div>
  )
}
