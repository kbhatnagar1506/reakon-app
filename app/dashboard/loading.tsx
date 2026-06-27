// Shown instantly on every dashboard navigation while the page's server data
// loads — the sidebar stays put and the content area shows this skeleton, so
// section switches feel immediate instead of frozen.
export default function Loading() {
  return (
    <div className="p-8 max-w-6xl">
      <div className="mb-6 h-8 w-44 animate-pulse rounded-lg bg-gray-200/70" />
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-4 lg:max-w-3xl">
          <div className="h-24 animate-pulse rounded-3xl bg-gray-100" />
          <div className="h-44 animate-pulse rounded-3xl bg-gray-100" />
          <div className="h-6 w-32 animate-pulse rounded bg-gray-100" />
          <div className="h-20 animate-pulse rounded-2xl bg-gray-100" />
          <div className="h-20 animate-pulse rounded-2xl bg-gray-100" />
          <div className="h-20 animate-pulse rounded-2xl bg-gray-100" />
        </div>
        <aside className="hidden w-full lg:block lg:w-96">
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-gray-100 bg-white py-14 shadow-[0_1px_3px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.10)]">
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video
              src="/loading.mp4"
              autoPlay
              loop
              muted
              playsInline
              aria-hidden="true"
              className="h-44 w-44 object-contain"
            />
            <p className="text-xs font-medium text-gray-400">Loading your dashboard…</p>
          </div>
        </aside>
      </div>
    </div>
  )
}
