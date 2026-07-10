// Instant loading UI for the CA console (CaConsoleView): the page awaits a CA
// profile + full portfolio + pending-link-requests fetch before rendering, so this
// skeleton loosely mirrors that view's shape — sticky header, title row, summary
// tile strip, insight bar, book table — reusing the same background/borders/radii.
export default function Loading() {
  return (
    <div className="min-h-screen font-sans text-gray-900" style={{ background: "linear-gradient(180deg,#fafafa,#ffffff 55%)" }}>
      {/* top bar skeleton */}
      <header className="sticky top-0 z-30 border-b border-gray-200/70 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center gap-4 px-5 py-3">
          <div className="flex items-center gap-2">
            <div className="h-6 w-6 flex-shrink-0 animate-pulse rounded bg-gray-200" />
            <div className="ml-1 h-5 w-24 animate-pulse rounded-md bg-gray-100" />
          </div>
          <div className="ml-auto flex items-center gap-3">
            <div className="h-8 w-32 animate-pulse rounded-lg bg-gray-100" />
            <div className="h-8 w-8 animate-pulse rounded-full bg-gray-200" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 py-6">
        {/* title row skeleton */}
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-2">
            <div className="h-7 w-32 animate-pulse rounded bg-gray-200" />
            <div className="h-3.5 w-56 animate-pulse rounded bg-gray-100" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-9 w-28 animate-pulse rounded-lg bg-gray-100" />
            <div className="h-9 w-32 animate-pulse rounded-lg bg-gray-200" />
          </div>
        </div>

        {/* summary strip skeleton */}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-gray-100 bg-white p-3">
              <div className="h-2.5 w-16 animate-pulse rounded bg-gray-200" />
              <div className="h-5 w-20 animate-pulse rounded bg-gray-200" />
            </div>
          ))}
        </div>

        {/* AI insight bar skeleton */}
        <div className="mb-4 h-10 animate-pulse rounded-xl bg-emerald-50" />

        {/* book table skeleton */}
        <div className="space-y-2 rounded-xl border border-gray-100 bg-white p-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-9 animate-pulse rounded bg-gray-100" />
          ))}
        </div>
      </main>
    </div>
  )
}
