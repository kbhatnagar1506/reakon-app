// PR + auto-deploy pipeline test (2026-07-12) — confirms a PR merged to main
// actually reaches Heroku via the GitHub integration. Safe to remove anytime.
// Test #2 (2026-07-12): verifying CI + branch protection block merge until checks pass.
// Test #3 (2026-07-12): confirming the Vercel check is gone after removing the integration.
// Test #4 (2026-07-12): verifying only reakon-in's approval (CODEOWNERS + enforce_admins) can unblock merge.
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

    // Every CSP directive EXCEPT frame-ancestors is identical across routes.
    // frame-ancestors is appended per-route because the /demo/* pages are meant to
    // be iframed on the marketing site (reakon.in) while everything else must not be.
    const cspBase = [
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
    ]

    // Headers common to every route (framing controls are added per-route below).
    const common = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ]

    // The marketing site (reakon.in) embeds the synthetic PRODUCT DEMO pages (/demo/*)
    // in iframes. Those pages carry no real user data and never authenticate, so they
    // are safe to frame from Reakon's own domains. Everything else — the real
    // dashboard, the authenticated CA console at /ca, every API route — stays
    // un-embeddable. NOTE for the demo rule: NO X-Frame-Options is sent — it can't
    // express an allowlist (ALLOW-FROM is dead in modern browsers) and sending DENY
    // would override frame-ancestors; frame-ancestors is the modern, granular control.
    const embedAncestors = `frame-ancestors 'self' https://reakon.in https://*.reakon.in`

    return [
      {
        // Embeddable product demos. The catch-all rule below excludes /demo via a
        // negative lookahead, so these paths get exactly ONE CSP header (this one) —
        // two CSPs would be intersected by the browser and re-block framing.
        source: '/demo/:path*',
        headers: [
          ...common,
          { key: 'Content-Security-Policy', value: [...cspBase, embedAncestors].join('; ') },
        ],
      },
      {
        // Everything EXCEPT /demo/* — strict, never embeddable.
        source: '/((?!demo).*)',
        headers: [
          ...common,
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: [...cspBase, `frame-ancestors 'none'`].join('; ') },
        ],
      },
    ]
  },
}

export default nextConfig
