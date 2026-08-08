import { defineConfig } from "vitest/config"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"

// The app uses the "@/…" path alias (see tsconfig `paths`). Vitest resolves modules
// itself, so mirror that alias here or every "@/lib/…" import in a test fails.
const root = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: { "@": root },
  },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts", "app/**/*.test.ts"],
    // Domain logic is pure + deterministic — no setup files, no globals needed.
  },
})
