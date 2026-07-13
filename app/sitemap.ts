import type { MetadataRoute } from "next"

// app.reakon.in is mostly an authenticated dashboard, not a marketing site —
// only the handful of routes that are genuinely public and content-bearing
// belong here. /dashboard, /workspace, /api are excluded (see robots.ts).
export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://app.reakon.in"
  const now = new Date()

  return [
    { url: base, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/ca`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/demo`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/demo/ca`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/demo/workspace`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
  ]
}
