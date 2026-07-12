import { dirname } from "path"
import { fileURLToPath } from "url"
import { FlatCompat } from "@eslint/eslintrc"

// eslint-config-next@15 ships a legacy eslintrc-style config ({ extends: [...] }),
// so ESLint 9's flat config needs FlatCompat to translate it. This mirrors what
// create-next-app@15 generates. (next-16's config exports flat arrays directly and
// wouldn't need this — revisit when the app moves to Next 16.)
const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) })

const eslintConfig = [
  // next/core-web-vitals = @next/next + react + react-hooks recommended, with the
  // Core-Web-Vitals rules promoted to errors. Catches real bugs (async client
  // components, <a> for internal nav, <img> over next/image, hook misuse) without
  // the @typescript-eslint flood that next/typescript would add on this codebase.
  ...compat.extends("next/core-web-vitals"),
  {
    rules: {
      // Flags natural apostrophes/quotes in JSX copy ("Don't" → "Don&apos;t").
      // It catches no bug, and the alternative is littering legal/marketing text
      // (28 hits in terms/page.tsx alone) with HTML entities. Intentionally off —
      // this is the one noise rule standing between the codebase and a green gate.
      "react/no-unescaped-entities": "off",
    },
  },
  {
    ignores: [
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "node_modules/**",
    ],
  },
]

export default eslintConfig
