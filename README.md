<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/kbhatnagar1506/reakon-app/main/public/reakon-logo-white.png" />
  <img src="https://raw.githubusercontent.com/kbhatnagar1506/reakon-app/main/public/reakon-logo-black.png" width="240" alt="Reakon" />
</picture>

### India's first WhatsApp-native GST Input-Tax-Credit protection platform

**Stop leaking Input Tax Credit.** Reakon watches a business's GST filings, reconciles every purchase invoice against what suppliers *actually* filed, and tells you exactly what to claim, what's at risk, and what to chase — delivered on WhatsApp, where Indian business owners already live.

<p>
  <a href="https://app.reakon.in"><img src="https://img.shields.io/badge/app-live-1f6feb?style=flat-square&logo=rocket&logoColor=white" alt="Live" /></a>
  <img src="https://img.shields.io/badge/Made%20in-India%20%F0%9F%87%AE%F0%9F%87%B3-FF9933?style=flat-square" alt="Made in India" />
  <img src="https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/tests-33%20passing-3fb950?style=flat-square&logo=vitest&logoColor=white" alt="Tests" />
  <img src="https://img.shields.io/badge/license-Proprietary-red?style=flat-square" alt="License" />
</p>

<a href="https://app.reakon.in"><b>Live app</b></a> &nbsp;·&nbsp; <a href="https://reakon.in"><b>Website</b></a> &nbsp;·&nbsp; <a href="#-how-it-works"><b>Architecture</b></a>

</div>

---

## 🎥 Demo

<div align="center">

<video src="https://raw.githubusercontent.com/kbhatnagar1506/reakon-app/main/public/loading.mp4" controls muted loop width="480"></video>

<sub><i>Reakon in motion. (Full product walkthrough coming soon.)</i></sub>

</div>

---

## 🧭 About

Under India's GST regime, a business can only reclaim the tax it paid on purchases (**Input Tax Credit**) if the *supplier* has correctly filed that invoice with the government. In practice suppliers file late, file wrong, or don't file at all — and every mismatch quietly forfeits real money. Add a maze of statutory deadlines (§16(4), IMS deemed-acceptance, 180-day reversal) and most businesses simply **lose lakhs in claimable credit** without ever knowing.

**Reakon closes that gap automatically.** It:

1. **Syncs** a company's four GST returns (GSTR-2B / 2A / 3B / 1) directly from the government via a licensed GSP.
2. **Reconciles** every purchase invoice against supplier filings — matched, mismatched, missing, duplicate, or blocked.
3. **Surfaces** exactly what's recoverable, what's at risk, and what's forfeit — with the legal deadline attached to each.
4. **Acts** on WhatsApp: accept/reject invoices under the new IMS mandate, nudge non-filing vendors, and answer plain-English GST questions through an AI agent.

## 🇮🇳 Why "India's first"

Plenty of tools *file* GST returns. Reakon is built around a different, sharper wedge:

- **WhatsApp-native, not dashboard-first.** Owners accept/reject IMS invoices, get ITC verdicts, and ask questions entirely in chat — the channel Indian SMBs actually use.
- **IMS-first.** Purpose-built for the **Invoice Management System** mandate (in force since 2026), where inaction auto-accepts invoices into your books.
- **Protection, not paperwork.** The product's job is to *defend credit and hit deadlines*, not just push returns to the portal.
- **Proactive.** It warns you *before* a §16(4) deadline forfeits credit — not after.

## ✨ What it does

| Area | What it does |
|------|--------------|
| 🔄 **GST sync** | Pulls GSTR-2B, live 2A, 3B, and GSTR-1 from the GSP into versioned snapshots; a self-gating sync skips already-current users (~90% fewer API calls). |
| 🧮 **ITC reconciliation** | Matches every bill to supplier filings → matched / value-mismatch / duplicate / missing-in-2B / not-claimable / unbooked, each with its money impact. |
| ⚖️ **Deadline engine** | One normalized clock for §16(4) claim limits, IMS 14th deemed-acceptance, 180-day reversal, and GSTR-1/3B filing — bucketed by urgency. |
| 🤖 **WhatsApp AI agent** | Gemini tool-calling agent that answers GST questions and executes confirmation-gated actions (IMS accept/reject, vendor nudges). |
| 📥 **IMS console** | Accept/reject inbound invoices before they auto-enter your 2B. |
| 🏷️ **Vendor recovery** | Finds non-filing suppliers costing you credit and helps chase them. |
| 🧾 **CA console** | A portfolio view + Tally export for accountants managing many clients. |

## 🏗️ How it works

```mermaid
flowchart LR
    GSTN["GSTN · GSP APIs"] -- "2B · 2A · 3B · 1" --> DB[("Supabase<br/>versioned snapshots")]
    Bills["Your purchase<br/>invoices"] -- "AI extraction" --> DB
    DB --> RECON["Reconciliation<br/>engine · lib/gst"]
    RECON --> DL["Deadline engine<br/>§16(4) · IMS · 180-day"]
    RECON --> VERDICT{"ITC verdict<br/>claimable · at-risk · forfeit"}
    DL --> VERDICT
    VERDICT --> DASH["Dashboard"]
    VERDICT --> WA["WhatsApp AI agent"]
    WA -- "accept / reject · nudges · Q&A" --> OWNER(("Business<br/>owner"))
    INV["Invariant checker"] -. "deploy gate +<br/>daily self-check" .-> VERDICT
```

Every headline number is **correctness-locked**: a set of cross-page invariants runs as a deploy gate *and* a daily production self-check, so figures can never silently drift across the dashboard and the WhatsApp messages.

## 🛠️ Tech stack

<p>
  <img src="https://img.shields.io/badge/Next.js%2015-000000?style=flat-square&logo=nextdotjs&logoColor=white" />
  <img src="https://img.shields.io/badge/React%2019-20232A?style=flat-square&logo=react&logoColor=61DAFB" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/Supabase-3FCF8E?style=flat-square&logo=supabase&logoColor=white" />
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" />
  <img src="https://img.shields.io/badge/Heroku-430098?style=flat-square&logo=heroku&logoColor=white" />
  <img src="https://img.shields.io/badge/Twilio-F22F46?style=flat-square&logo=twilio&logoColor=white" />
  <img src="https://img.shields.io/badge/Gemini-8E75B2?style=flat-square&logo=googlegemini&logoColor=white" />
  <img src="https://img.shields.io/badge/Cloudflare-F38020?style=flat-square&logo=cloudflare&logoColor=white" />
</p>

Next.js 15 (App Router) · React 19 · TypeScript (strict) · Supabase (Postgres + RLS) · Heroku · Twilio (WhatsApp) · Google Gemini · Cloudflare Turnstile · GSP APIs (WhiteBooks) · pnpm.

## 🔬 Engineering highlights

The parts I'm proud of, and why they matter:

- **Correctness system** — cross-page invariants (`lib/gst/invariants.ts`) enforced as a **deploy gate** and a **daily prod self-check**. The money math can't drift.
- **CI that catches real bugs** — 5 parallel jobs: typecheck · lint · **unit tests (vitest)** · production build · secret-scan (gitleaks) — plus Dependabot.
- **Executable spec for the money math** — the test suite pins the exact domain rules: IST period boundaries, §16(4) `30-Nov-23:59:59-IST` deadlines, the rolling current/claim windows, and the `filed / pending / not_synced` filing-state model.
- **IST-canonical time layer** (`lib/ist.ts`) — one place for all period/deadline math, so a UTC-vs-IST slip can't shift a deadline by half a day.
- **Self-gating sync** — skips users already current with the portal, cutting external GSP calls by ~90%.
- **Discipline** — `strict: true`, ~0 `any`, no `@ts-ignore`, documented lint config.

## 🚀 Getting started

```bash
pnpm install
cp .env.example .env.local   # fill in values (see .env.example for all 38 vars)
pnpm dev                     # http://localhost:3000
```

```bash
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint
pnpm test        # vitest
pnpm build       # production build
```

## 📁 Project structure

```
app/          Next.js App Router — dashboard, CA console, API routes, cron
lib/gst/      the GST domain core — sync, reconcile, deadlines, IMS, invariants
lib/          IST time layer, AI extraction, WhatsApp, auth, storage
components/   shared UI kit (Radix + Tailwind)
supabase/     migrations & schema
```

## 📜 License

Proprietary — © 2026 Reakon (Krishna Bhatnagar). All rights reserved. See [LICENSE](LICENSE).
This repository is public to showcase the engineering; it is **not** open-source and may not be reused without written permission.

## 📬 Contact

**Krishna Bhatnagar** — Founder & CTO
[reakon.in](https://reakon.in) · [krishna@profitwise.app](mailto:krishna@profitwise.app)

<div align="center"><sub>Built in India 🇮🇳 to keep Indian businesses' hard-earned tax credit where it belongs — with them.</sub></div>
