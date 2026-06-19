export const runtime = "nodejs"

import ConnectorsSection from "../ConnectorsSection"

export default function ConnectorsPage() {
  return (
    <div className="p-8 max-w-2xl">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Connectors</h1>
        <p className="text-sm text-gray-500 mt-1">
          Connect external accounts to unlock full ITC protection and reconciliation.
        </p>
      </div>
      <ConnectorsSection />
    </div>
  )
}
