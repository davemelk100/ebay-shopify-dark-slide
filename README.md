# eBay Best Offer Automation

Automatically evaluate and respond to eBay Best Offers and auction bids using configurable, priority-ordered rules — with live Shopify SKU matching, fee/margin calculations, and a full audit trail.

This is a [Next.js](https://nextjs.org) project bootstrapped with [v0](https://v0.app).

## Overview

This tool connects your eBay seller account to your Shopify catalog and helps you decide — or automatically decide — how to respond to incoming Best Offers and bids. Items are matched between eBay and Shopify **by SKU**, fees and margins are estimated, and your rules determine whether to **accept**, **decline**, or **counter** each offer.

## Features

- **Active Bids dashboard** — Polls eBay for pending Best Offers and auction bids and displays only items whose eBay SKU matches a Shopify product SKU.
- **Rule engine** — Priority-ordered rules evaluate each offer against gross price, net, margin %, or profit thresholds and recommend accept / decline / counter.
- **Smart counters** — When an offer fails the rules, the engine solves for the **minimum counter amount** (≥ the buyer's offer, ≤ the BIN price) that would satisfy every active rule and recommends Counter at that price. If no amount can satisfy all rules, it falls back to Decline.
- **Rule testing** — A test dialog lets you simulate an offer against one or multiple selected rules using sample cards, with a full breakdown of which rules matched and why.
- **Rule explanations** — When no rule applies, the UI explains why each active rule was skipped or failed to match.
- **Action results** — When an action is taken on a bid, the app shows which rule was applied and whether it succeeded.
- **Deployment resilience** — Server-action calls detect stale bundles after a new deploy and transparently reload into the new build instead of erroring.
- **Fee & margin calculator** — Estimates eBay final-value fees (including tiered rates and Top-Rated-Seller discount) and net proceeds; computes margin against Shopify cost.
- **Fee profiles** — Reusable fee configurations applied during evaluation.
- **Audit history** — Every evaluation and action is logged and exportable.
- **Authentication** — Invite-only email/password auth via Better Auth, with an in-app allowlist manager, password reset, and route protection middleware.

## Tech Stack

- **Framework:** Next.js (App Router) + React
- **Database:** Neon (PostgreSQL) via Drizzle ORM
- **Auth:** Better Auth (email/password, invite-only allowlist)
- **Email:** Resend (password reset)
- **UI:** Tailwind CSS, Radix UI primitives, lucide-react icons
- **Integrations:** eBay Trading API, Shopify Admin API
- **Testing:** Vitest (unit), Playwright (e2e)

## Project Structure

```
app/
  page.tsx                     # Dashboard (Active Bids, Rules, Fee Profiles, Audit, Access tabs)
  sign-in/ sign-up/            # Invite-gated auth pages
  forgot-password/ reset-password/
  actions/                     # Server actions: ebay, shopify, rules, allowlist, email
  api/auth/[...all]/           # Better Auth handler
  api/ebay/notifications/      # Secured eBay notification webhook
lib/
  auth.ts auth-client.ts       # Better Auth config + client (hardened pg pools)
  db/                          # Drizzle schema + connection
  fee-calculator.ts            # Fee/margin math, rule evaluation + minimum-counter solver
  stale-deployment.ts          # Detects/recovers from stale server-action bundles
  ebay/ inventory-store.ts     # eBay helpers
middleware.ts                  # Session route guard
tests/unit/                    # Vitest tests (fee calculator + rule engine)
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

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL connection string |
| `BETTER_AUTH_SECRET` | Secret used by Better Auth (e.g. `openssl rand -base64 32`) |
| `RESEND_API_KEY` | Sending password-reset emails via Resend |
| `EBAY_NOTIFICATION_VERIFICATION_TOKEN` | Shared token to verify incoming eBay notification webhooks |
| `EBAY_SELLER_USER_MAP` | Optional `sellerId:userId` map for multi-seller webhook routing |
| `DEFAULT_USER_ID` | Fallback owner for single-operator webhook setups |
| `SHOPIFY_STORE_DOMAIN` | Shopify store hostname |
| `SHOPIFY_STOREFRONT_ACCESS_TOKEN` | Shopify Storefront API token |

eBay and Shopify Admin API credentials are also required for live data — see the respective server actions in `app/actions/`.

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

## Built with v0

This repository is linked to a [v0](https://v0.app) project. You can continue developing by visiting the link below -- start new chats to make changes, and v0 will push commits directly to this repo. Every merge to `main` will automatically deploy.

[Continue working on v0 →](https://v0.app/chat/projects/prj_yNKSp9N2za20Vr8F5MMpugUsTVLi)
