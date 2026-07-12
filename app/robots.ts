import type { MetadataRoute } from "next"

// /dashboard and /workspace are login-gated (dead-end redirects for a crawler
// anyway) and /api is never meant to be indexed. /ca and /demo/* render a
// public demo view when unauthenticated, so they're safe to crawl.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/dashboard", "/workspace", "/api"],
    },
    sitemap: "https://app.reakon.in/sitemap.xml",
  }
}
