# Reakon

> **GST Input-Tax-Credit protection for Indian businesses.**

Reakon syncs a business's GST returns (**GSTR-2B / 2A / 3B / 1**), reconciles every purchase invoice against what suppliers actually filed, and surfaces **recoverable** and **at-risk** Input Tax Credit — delivered WhatsApp-first with an AI compliance agent.

🔗 **Live:** https://app.reakon.in

---

## Tech stack

| Layer | Tech |
|-------|------|
| App | Next.js 15 (App Router), TypeScript, React |
| Data | Supabase (Postgres, RLS, migrations) |
| Deploy | Heroku + Heroku Scheduler (cron jobs) |
| Messaging | Twilio (WhatsApp) |
| AI | Google Gemini (invoice extraction + agent) |
| Security | Cloudflare Turnstile |
| GST data | GSP APIs (WhiteBooks / Sandbox.co.in) |
| Tooling | pnpm 10 |

---

## Architecture

**GST data pipelines** — four government returns sync from GSP APIs into versioned Supabase snapshot tables:
- **GSTR-2B** (monthly inbound credit), **GSTR-2A** (live daily), **GSTR-3B** (claimed ITC), **GSTR-1** (outward sales).
- A self-gating sync skips users already current, cutting external GSP calls ~90%.

**ITC reconciliation engine** (`lib/gst/`) — matches purchase bills against supplier filings into buckets (matched · value-mismatch · duplicate · missing-in-2B · not-claimable · unbooked), with §16(4) and 17(5) legal-deadline logic and an explicit `filingState` model that prevents data gaps from being mis-booked as recoverable credit.

**WhatsApp agent** (`lib/agent/`) — a Gemini tool-calling agent that answers GST questions and executes confirmation-gated actions, including the GST-mandated **IMS** accept/reject flow.

**Correctness system** (`lib/gst/invariants.ts`) — cross-page invariants run as a deploy gate (`pnpm verify-numbers`) **and** a daily production self-check cron. If any headline number drifts, it raises an alert.

---

## Development

```bash
pnpm install
pnpm dev          # http://localhost:3000
```

Configure environment variables in `.env.local` (ask a maintainer — **never commit secrets**).

**Useful scripts:**

```bash
pnpm build                     # production build
pnpm lint                      # eslint
pnpm verify-numbers <userId>   # run the ITC invariant checker for a user
```

---

## Deploy

Hosted on **Heroku**; every merge to `main` deploys. Scheduled jobs (GST syncs, WhatsApp reminders, self-checks) run via **Heroku Scheduler**. `pnpm verify-numbers` gates releases.

---

## Contributing

> ⚠️ **`main` is protected — no direct pushes.** Every change ships via Pull Request.

- PRs require **code-owner review** (`.github/CODEOWNERS`).
- CI must pass: **typecheck · lint · build · secret-scan** (`.github/workflows/ci.yml`).
- Dependencies are kept current by **Dependabot**.

---

© Reakon. Proprietary — all rights reserved.
