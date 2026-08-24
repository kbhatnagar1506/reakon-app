# Reakon

Reakon is a GST compliance platform for Indian businesses, built on Next.js 15 (App Router), React 19, TypeScript, and Supabase. It protects a business's Input Tax Credit (ITC) — reconciling purchase bills against the GST portal (GSTR-2A/2B), managing the IMS inbox, tracking deadlines, and chasing vendors — reachable both through a web dashboard and a WhatsApp bot.

## Project Overview

- **Framework**: Next.js 15.5.18 (App Router, RSC)
- **UI**: React 19 with Radix UI primitives, Tailwind CSS 4.x
- **Font**: Inter (all text)
- **Database/Auth**: Supabase (Postgres + `@supabase/ssr`)
- **Forms**: React Hook Form + Zod validation
- **AI**: Google Gemini (`@google/genai`) for document extraction; "Reakon AI" in-app assistant (`/api/assistant`)
- **Messaging**: Twilio WhatsApp Business Platform (the primary interface for many users)
- **GST connectivity**: WhiteBooks (BVM IT Consulting Services), a licensed GSP, for GSTR-2A/2B/IMS access
- **Bot protection**: Cloudflare Turnstile on the OTP-send flow
- **Package manager**: pnpm (`pnpm@10.20.0`, Node 24.x)

## Architecture

### Directory structure

```
/app
  page.tsx           - Login / signup (root route)
  privacy/, terms/    - Legal pages
  layout.tsx          - Root layout (Inter font)
  dashboard/          - Business-owner web app (authenticated)
  ca/                 - CA (accountant) console — multi-client view
  demo/               - Public, no-login demo shell (mirrors dashboard + CA console with sample data)
  workspace/           - Shared workspace view
  api/                 - Route handlers: auth, otp, gst, whatsapp, documents, bills, vendors, tally, cron, assistant, ca, account, dev
  _components/         - App-wide client components (Turnstile, OtpInput, AssistantDock = "Reakon AI")
/components/ui        - shadcn/Radix-based primitive components
/lib
  gst/                 - Core GST domain logic: returns, reconcile, IMS, 2A/2B sync, deadlines, credit history, overview verdict, WhiteBooks client
  agent/               - Reakon AI / WhatsApp agent logic
  ca/                  - CA-console-specific data helpers
  followups/, notify/  - Notification/reminder pipelines
  tally/               - Tally export
  supabase/            - Supabase client helpers (server/browser)
  documents.ts, extract.ts, extract-validate.ts, ingest.ts, gemini.ts - document upload/extraction pipeline
  session.ts, otp.ts, argon2.ts, turnstile.ts - auth
/public                - Static assets (Reakon logo, GST logo, AI mark)
```

### Key surfaces

- **`app/dashboard/*`** — the business-owner web app: Overview, Vendors, IMS, Reconcile, Documents, GSTR-2A, My GST (returns), Credit (ITC history), Deadlines, Connectors (GST portal OTP connect flow), Settings. Auth-gated via `lib/session.ts` + Supabase; a CA account is redirected to `/ca` instead.
- **`app/ca/*`** — the CA console: one accountant manages many clients, each with the same tab set as the owner dashboard (`SpreadsheetGrid`-based rows).
- **`app/demo/*`** — public, unauthenticated demo mirroring both the owner dashboard (`app/demo/(shell)/*`) and CA console (`app/demo/ca`) with sample data, embeddable as an iframe on the marketing site.
- **`app/_components/AssistantDock.tsx`** — "Reakon AI", a full-screen assistant reachable from both the dashboard and CA console (`mode="owner" | "ca"`, `demo` prop for the sandboxed response). Click any element carrying `data-ai-ref="..."` anywhere on the page (rows, stat tiles, cards) to make it the reference for the next question.
- **`app/api/gst/*`** — GST portal connect/OTP flow, 2A live sync, reconcile, IMS actions, returns.
- **`app/api/whatsapp/*`** + **`lib/agent/`** — the WhatsApp bot: same underlying data/reconciliation engine as the dashboard, driven by inbound Twilio webhooks.
- **`app/api/cron/*`** — scheduled jobs (also invocable via `pnpm gst-sync`, `pnpm gst-ims`, `pnpm gst-2a`, `pnpm gst-reconcile`, `pnpm gst-reminders`, `pnpm vendor-escalate`, `pnpm notify-drain`, `pnpm self-check`, `pnpm purge`), authenticated with `CRON_SECRET` against `APP_URL`.

## Design system

- **Color theme**: neutral gray base with emerald (credit/success), amber (attention/at-risk), red (overdue/blocked) — color is rationed to meaning, not decorative.
- **Typography**: Inter, `--font-inter` / `--font-sans`.
- **Cards**: consistent `CARD_SHADOW` tokens defined per view (`0 1px 2-3px ... , 0 8-24px ...`).
- **Icons**: Lucide React throughout.
- **Money**: always via `lib/format.ts` (`inr`, `inrCompact`) — never hand-rolled formatting.

## Development

```bash
pnpm install
pnpm dev      # http://localhost:3001 (or next available port)
pnpm build
pnpm start
pnpm lint     # eslint . — fails CI only on errors, warnings are a visible backlog
npx tsc --noEmit   # the actual type-safety gate; next.config sets typescript.ignoreBuildErrors: true
```

## Repo rules (enforced in CI / branch protection on `main`)

- **CODEOWNERS**: every merge into `main` requires an approving review from `@reakon-in` (`.github/CODEOWNERS`).
- **CI** (`.github/workflows/ci.yml`, required on every PR into `main`), four parallel jobs:
  - `typecheck` — `tsc --noEmit` (the only real TS gate, since the Next.js build ignores type errors)
  - `lint` — `eslint .`, fails only on errors
  - `build` — a real `next build` with dummy env vars
  - `secret-scan` — gitleaks over the PR's commits (this is a financial platform; a leaked Supabase/Twilio/GST credential is treated as a live breach)

## Code style

- **Language**: TypeScript, strict-ish (see CI note above on `ignoreBuildErrors`)
- **Components**: functional, hooks-based; server components by default in `app/`, `"use client"` only where interactivity is needed
- **Styling**: Tailwind utility classes; avoid custom CSS
- **Naming**: camelCase for variables/functions, PascalCase for components
- **Comments**: sparse — only to explain non-obvious "why" (see the extensive header comments in `next.config.mjs`'s CSP block and `lib/gst/*` for the house style)
- No feature flags / backwards-compat shims — change code directly

## Security notes

- CSP, HSTS, and frame-ancestors are configured per-route in `next.config.mjs` — `/demo/*` is embeddable from `reakon.in`, everything else is not.
- Cloudflare Turnstile gates the OTP-send flow.
- GST/Supabase credentials are never sent to the AI (Anthropic Claude API, used for invoice field extraction) — only invoice images/PDFs.
- No client ever talks to Supabase directly with the anon key; every data fetch goes through same-origin `/api/*` routes.

## Git notes

- No fixed branching convention beyond: work on a feature branch, open a PR into `main`, CI + code-owner review required to merge.
- Commits should be descriptive and focused.
