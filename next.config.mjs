/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // pdf-parse v2 uses pdfjs-dist which references DOM globals (DOMMatrix etc.)
  // at module load time — keep them as native CJS requires so Next.js never
  // tries to bundle or statically evaluate them.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
  async headers() {
    // Verified against the actual app before writing this — nothing here is guessed:
    //   - no <script> tag anywhere in app/ or components/ (grep confirmed) — the only
    //     inline scripts are Next.js App Router's own hydration/RSC-stream bootstrap,
    //     which needs 'unsafe-inline' on script-src (no nonce middleware here yet).
    //   - inline style={{...}} is used extensively (gradients, dynamic layout) — React
    //     renders that as a style="" attribute, which style-src nonces can't cover, so
    //     'unsafe-inline' on style-src is required, not optional, for this codebase.
    //   - every client fetch() call is confirmed same-origin ("/api/...") — the browser
    //     never talks to Supabase directly (the anon-key client was dead code, deleted).
    //   - the ONE cross-origin resource is Supabase Storage: document preview <img> and
    //     the PDF-preview <iframe> both load a signed URL directly from the Storage
    //     origin (NEXT_PUBLIC_SUPABASE_URL) — that's img-src/frame-src, not connect-src.
    //   - Cloudflare Turnstile (app/_components/Turnstile.tsx, gates the OTP-send flow)
    //     needs its own three additions, per Cloudflare's own CSP guidance: the widget
    //     script itself (script-src), the interactive-challenge iframe it can render
    //     (frame-src), and its own background verification calls (connect-src).
    const supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
    const turnstileOrigin = 'https://challenges.cloudflare.com'
    const csp = [
      `default-src 'self'`,
      `script-src 'self' 'unsafe-inline' ${turnstileOrigin}`,
      `style-src 'self' 'unsafe-inline'`,
      `img-src 'self' data: blob: ${supabaseOrigin}`.trim(),
      `font-src 'self' data:`,
      `connect-src 'self' ${turnstileOrigin}`,
      `frame-src ${supabaseOrigin} ${turnstileOrigin}`.trim(),
      `object-src 'none'`,
      `base-uri 'self'`,
      `form-action 'self'`,
      `frame-ancestors 'none'`,
    ].join('; ')

    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Content-Security-Policy',
            value: csp,
          },
        ],
      },
    ]
  },
}

export default nextConfig
