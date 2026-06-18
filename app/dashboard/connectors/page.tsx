export const runtime = "nodejs"

import ConnectorsSection from "../ConnectorsSection"

export default function ConnectorsPage() {
  return (
    <div className="p-8 max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-gray-900">Connectors</h1>
        <p className="text-sm text-gray-500 mt-1">
          Connect your GST account so Reakon can read your GSTR-2A / 2B and protect your Input Tax Credit.
        </p>
      </div>
      <ConnectorsSection />
    </div>
  )
}
