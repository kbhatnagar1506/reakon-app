// Instant loading UI for a CA's client workspace (CaClientDetailView): the page
// awaits a ~13-query Promise.all (lib/ca/portal buildWorkspaceDetail) before it can
// render anything, so this skeleton loosely mirrors that view's shape — app bar,
// KPI band, toolbar, sheet rows — using the same grays/borders/background as the
// real thing so the swap-in doesn't jar.
export default function Loading() {
  return (
    <div className="flex min-h-screen flex-col font-sans text-gray-900" style={{ background: "#f3f4f6" }}>
      {/* app bar skeleton */}
      <header className="flex items-center gap-4 border-b border-gray-300 bg-white px-5 py-2.5">
        <div className="h-6 w-6 flex-shrink-0 animate-pulse rounded bg-gray-200" />
        <span className="h-4 w-px bg-gray-200" />
        <div className="h-4 w-16 animate-pulse rounded bg-gray-200" />
        <span className="text-gray-300">/</span>
        <div className="h-7 w-7 animate-pulse rounded-md bg-gray-200" />
        <div className="min-w-0 flex-1 space-y-1.5 py-0.5">
          <div className="h-3.5 w-40 animate-pulse rounded bg-gray-200" />
          <div className="h-2.5 w-28 animate-pulse rounded bg-gray-100" />
        </div>
        <div className="ml-auto h-8 w-32 animate-pulse rounded-md bg-gray-200" />
      </header>

      {/* KPI band skeleton */}
      <div className="grid grid-cols-2 gap-px border-b border-gray-300 bg-gray-300 sm:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="space-y-2 bg-white px-4 py-3">
            <div className="h-2.5 w-20 animate-pulse rounded bg-gray-200" />
            <div className="h-5 w-16 animate-pulse rounded bg-gray-200" />
          </div>
        ))}
      </div>

      {/* toolbar skeleton (sheet name + search) */}
      <div className="flex items-center gap-3 border-b border-gray-300 bg-[#f9fafb] px-4 py-1.5">
        <div className="h-3 w-24 animate-pulse rounded bg-gray-200" />
        <div className="h-4 w-14 animate-pulse rounded bg-gray-200" />
        <div className="ml-auto h-7 w-64 animate-pulse rounded-md bg-gray-200" />
      </div>

      {/* sheet rows skeleton */}
      <div className="flex-1 space-y-2 bg-white p-4">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-8 animate-pulse rounded bg-gray-100" />
        ))}
      </div>
    </div>
  )
}
