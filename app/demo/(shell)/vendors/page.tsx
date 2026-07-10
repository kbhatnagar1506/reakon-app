// Demo · Vendors
import VendorsView from "@/app/dashboard/vendors/VendorsView"
import { demoVendors } from "@/lib/demo/data"

export const metadata = { title: "Vendors (Demo)" }

export default function DemoVendorsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
      <VendorsView view={demoVendors} demo />
    </div>
  )
}
