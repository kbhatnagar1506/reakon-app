// Shown instantly on every dashboard navigation while the page's server data
// loads — just the Reakon video loader, centered.
export default function Loading() {
  return (
    <div className="flex min-h-[80vh] items-center justify-center p-8">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        src="/loading.mp4"
        autoPlay
        loop
        muted
        playsInline
        aria-hidden="true"
        className="h-40 w-40 object-contain mix-blend-multiply"
      />
    </div>
  )
}
