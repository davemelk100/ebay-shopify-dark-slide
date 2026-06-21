# eBay Best Offer Automation

Automatically evaluate and respond to eBay Best Offers and auction bids using configurable, priority-ordered rules — with live Shopify SKU matching, fee/margin calculations, and a full audit trail.

This is a [Next.js](https://nextjs.org) project bootstrapped with [v0](https://v0.app).

## Overview

This tool connects your eBay seller account to your Shopify catalog and helps you decide — or automatically decide — how to respond to incoming Best Offers and bids. Items are matched between eBay and Shopify **by SKU**, fees and margins are estimated, and your rules determine whether to **accept**, **decline**, or **counter** each offer.

> **SKU is the join key.** An eBay offer is only treated as the same item as a Shopify product when their SKUs match exactly. Matching is never done by title or item ID across the two systems.

## Features

- **Active Bids dashboard** — Polls eBay for pending Best Offers and auction bids and displays only items whose eBay SKU matches a Shopify product SKU.
- **Inventory browsers** — Dedicated **eBay** and **Shopify** tabs browse each catalog directly, with search, filters, card/table views, and client-side pagination. Both render the first records immediately and load the rest in the background (via a single server-side crawl that is cached and shared across the app), then keep the loaded data cached so revisiting a tab doesn't refetch.
- **Rule engine** — Priority-ordered rules evaluate each offer against gross price, net, margin %, or profit thresholds and recommend accept / decline / counter.
- **Smart counters** — When an offer fails the rules, the engine solves for the **minimum counter amount** (≥ the buyer's offer, ≤ the BIN price) that would satisfy every active rule and recommends Counter at that price. If no amount can satisfy all rules, it falls back to Decline.
- **Off-eBay deal suggestion** — When an offer is recommended for counter or decline, the engine re-checks it under a zero-fee scenario; if the same offer would satisfy every active rule with no marketplace fees, the bid card surfaces a suggestion to move the deal off eBay.
- **Manual counters** — Send a counter offer directly from a bid card with a custom amount, the required counter quantity, and an optional comment (message) to the buyer.
- **Bid & offer history** — Each Active Bid and sold item can expand an eBay-style timeline of every recorded offer, counter, decline, and accept — including the buyer's message and your reply. Manual and automated (webhook) actions are both logged, so multi-offer negotiations accumulate over time.
- **Past Sales** — Pulls recent sold listings live from eBay and persists every observed sale to the database (keyed by eBay transaction id) so history accrues beyond eBay's 30-day window. The UI shows the 10 most recent and reports the full tracked count.
- **Rule testing** — A test dialog lets you simulate an offer against one or multiple selected rules using sample card records (no live products), with a full breakdown of which rules matched and why.
- **Counter offer testing** — Within the Test Rules dialog, simulate a specific counter amount (with an optional buyer comment) to confirm it would satisfy the selected rules before sending it live.
- **Rule explanations** — When no rule applies, the UI explains why each active rule was skipped or failed to match.
- **Action results** — When an action is taken on a bid, the app shows which rule was applied and whether it succeeded.
- **Deployment resilience** — Server-action calls detect stale bundles after a new deploy and transparently reload into the new build instead of erroring.
- **Fee & margin calculator** — Estimates eBay final-value fees (including tiered rates and Top-Rated-Seller discount) and net proceeds; computes margin against Shopify cost.
- **Fee profiles** — Reusable fee configurations applied during evaluation.
- **Audit history** — Every evaluation and action is logged and exportable, with three views: a flat activity table, app-recorded **Sales** threads grouped by offer, and live **Past Sales** pulled from eBay.
- **eBay notification webhook** — Secured endpoint that can evaluate/respond to offers as they arrive (with a dry-run mode).
- **Authentication** — Invite-only email/password auth via Better Auth, with an in-app allowlist manager, password reset, and route protection middleware.

## Tech Stack

- **Framework:** Next.js 16 (App Router) + React 19
- **Database:** Neon (PostgreSQL) via Drizzle ORM + `pg`
- **Auth:** Better Auth (email/password, invite-only allowlist)
- **Email:** Resend (password reset / invites)
- **UI:** Tailwind CSS v4, Radix UI primitives, lucide-react icons
- **Integrations:** eBay Trading API, Shopify Admin API
- **Testing:** Vitest (unit), Playwright (e2e)

## Project Structure

```
app/
  page.tsx                     # Dashboard (Active Bids, eBay, Shopify, Rules, Fee Profiles, Audit, Access tabs)
  sign-in/ sign-up/            # Invite-gated auth pages
  forgot-password/ reset-password/
  actions/                     # Server actions: ebay, shopify, rules, allowlist, email
  api/auth/[...all]/           # Better Auth handler
  api/ebay/notifications/      # Secured eBay notification webhook
components/
  sku-matches.tsx              # Active Bids cards + accept/decline/counter/apply-rule + bid history
  ebay-inventory.tsx           # eBay tab: live listing browser (search, filters, card/table, pagination)
  shopify-inventory.tsx        # Shopify tab: live product browser (search, filters, card/table, pagination)
  audit-history.tsx            # Audit log views: All Activity, Sales threads, Past Sales
  ebay-sales.tsx               # Past Sales list (live eBay sales) + per-item bid/offer history
  rules-list.tsx               # Rule management + Test Rules dialog
  rules-test-dialog.tsx        # Simulate an offer (or a specific counter) against one or more rules
lib/
  auth.ts auth-client.ts       # Better Auth config + client (hardened pg pools)
  db/                          # Drizzle schema + connection
  fee-calculator.ts            # Fee/margin math, rule evaluation, minimum-counter solver + off-eBay check
  sample-cards.ts              # Sample card records used by the rule tester
  stale-deployment.ts          # Detects/recovers from stale server-action bundles
  ebay/ inventory-store.ts     # eBay helpers
middleware.ts                  # Session route guard
scripts/                       # Maintenance scripts (e.g. re-auth a user)
tests/
  unit/                        # Vitest tests (fee calculator + rule engine)
  e2e/                         # Playwright tests (auth flow)
```

## Getting Started

Install dependencies and run the development server:

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

> Note: Authentication is invite-only. New accounts can only be created for emails present in the allowlist. Existing operators can add invites from the **Access** tab on the dashboard.

## Environment Variables

Set these in `.env.local` for local development, and in your hosting provider's project settings for production. On Vercel you can manage them in the dashboard or with the CLI: `vercel env add <NAME>` / `vercel env pull .env.local`.

### Core (required)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL connection string |
| `BETTER_AUTH_SECRET` | Secret used by Better Auth — generate with `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | Optional. Base URL of the app; auto-derived from Vercel/v0 env vars when unset |
| `RESEND_API_KEY` | Sending password-reset / invite emails via Resend |

### eBay

| Variable | Purpose |
| --- | --- |
| `EBAY_ENV` | `sandbox` (default) or `production` |
| `EBAY_APP_ID` | eBay app **App ID (Client ID)** |
| `EBAY_CERT_ID` | eBay app **Cert ID (Client Secret)** |
| `EBAY_DEV_ID` | eBay **Dev ID** |
| `EBAY_REFRESH_TOKEN` | OAuth refresh token (used to mint user access tokens) |
| `EBAY_AUTH_TOKEN` | Legacy Auth'n'Auth token (fallback when not using OAuth) |
| `EBAY_API_ENDPOINT` | Trading API endpoint (default `https://api.ebay.com/ws/api.dll`) |
| `EBAY_SITE_ID` | eBay site ID (default `0` = US) |
| `EBAY_COMPAT_LEVEL` | Trading API compatibility level (default `967`) |
| `EBAY_NOTIFICATION_VERIFICATION_TOKEN` | Shared token to verify incoming eBay notification webhooks |
| `EBAY_NOTIFICATION_ENDPOINT_URL` | Public URL eBay posts notifications to (for the challenge handshake) |
| `EBAY_SELLER_USER_MAP` | Optional `sellerId:userId,…` map for multi-seller webhook routing |
| `DEFAULT_USER_ID` | Fallback owner for single-operator webhook setups |
| `DRY_RUN_MODE` | When `true`, the webhook evaluates but does not submit responses to eBay |

### Shopify

| Variable | Purpose |
| --- | --- |
| `SHOPIFY_SHOP_DOMAIN` | Shopify store hostname (e.g. `your-store.myshopify.com`) |
| `SHOPIFY_API_KEY` | Shopify app **API key (Client ID)** |
| `SHOPIFY_API_SECRET_KEY` | Shopify app **API secret (Client Secret)** |
| `NEXT_PUBLIC_SHOPIFY_SHOP_DOMAIN` | Public store domain, used to build admin links in the UI |

### Testing (optional)

| Variable | Purpose |
| --- | --- |
| `E2E_BASE_URL` | Base URL for Playwright tests (defaults to `http://localhost:<PORT>`) |
| `E2E_TEST_EMAIL` / `E2E_TEST_PASSWORD` | Credentials for the e2e auth test |

## Where to Obtain Credentials

You can get every key below from a web dashboard, and most providers also offer a CLI for scripting and CI.

- **Neon (`DATABASE_URL`)** — Create a project and copy the pooled connection string from the [Neon Console](https://console.neon.tech/). CLI: [`neonctl`](https://neon.tech/docs/reference/neon-cli) (`neonctl connection-string`).
- **Resend (`RESEND_API_KEY`)** — Generate an API key in the [Resend Dashboard → API Keys](https://resend.com/api-keys). CLI: [`resend`](https://resend.com/docs/cli).
- **eBay (`EBAY_APP_ID`, `EBAY_CERT_ID`, `EBAY_DEV_ID`, OAuth/refresh tokens)** — Create application keysets in the [eBay Developer Program](https://developer.ebay.com/my/keys). Mint OAuth tokens with the [Auth & Tokens tools](https://developer.ebay.com/my/auth) (or the OAuth endpoints). Choose Sandbox vs Production keysets to match `EBAY_ENV`.
- **Shopify (`SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET_KEY`, `SHOPIFY_SHOP_DOMAIN`)** — Create a custom/app in the [Shopify Partners dashboard](https://partners.shopify.com/) or your store's **Settings → Apps and sales channels → Develop apps**. CLI: [Shopify CLI](https://shopify.dev/docs/api/shopify-cli) (`shopify app`).
- **`BETTER_AUTH_SECRET`** — Not from a dashboard; generate locally with `openssl rand -base64 32`.
- **Vercel project env vars** — Manage in the [Vercel Dashboard](https://vercel.com/dashboard) under **Settings → Environment Variables**, or with the [Vercel CLI](https://vercel.com/docs/cli) (`vercel env add`, `vercel env pull`).

## Database

The schema is defined with Drizzle ORM in `lib/db/schema.ts`, and the connection/`db` client lives in `lib/db/index.ts`. Core tables include `rules`, `fee_profiles`, `audit_log` (evaluations/actions, including buyer/seller messages and an opportunistic eBay `thread_id`), `sales` (persisted eBay sales history), `ruleset_versions`, `allowed_email` (invite allowlist), plus the Better Auth tables. The repo does not include migration tooling — tables are provisioned directly in Neon (via the [Neon Console](https://console.neon.tech/) SQL editor or `neonctl`). If you want versioned migrations, add [`drizzle-kit`](https://orm.drizzle.team/docs/kit-overview) and a `drizzle.config.ts`, then use `drizzle-kit generate` / `drizzle-kit push`.

## Scripts

```bash
pnpm dev            # Start the dev server
pnpm build          # Production build
pnpm start          # Start the production server
pnpm lint           # Lint
pnpm test           # Run unit tests (Vitest)
pnpm test:watch     # Watch unit tests
pnpm test:coverage  # Unit test coverage
pnpm test:e2e       # Playwright e2e tests
```

Maintenance helpers (run with Node, loading env first) live in the repo root and `scripts/`:

```bash
node --env-file=.env.local scripts/make-reauth-user.mjs   # Force a user to re-authenticate
node --env-file=.env.local make-test-user.mjs             # Create a test user
```

<!--
## Built with v0

This repository is linked to a [v0](https://v0.app) project. You can continue developing by visiting the link below -- start new chats to make changes, and v0 will push commits directly to this repo. Every merge to `main` will automatically deploy.

[Continue working on v0 →](https://v0.app/chat/projects/prj_yNKSp9N2za20Vr8F5MMpugUsTVLi)
-->
