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
}

export default nextConfig
