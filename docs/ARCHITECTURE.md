# OZRAN — System Architecture

> "No empty promises. Just the vision."

This document is the Phase 1 output: requirements analysis, module map, data model,
API contracts, security boundaries, third-party integrations, and the delivery roadmap.
Decisions that were not specified by the brief are recorded in **ADR** blocks.

---

## 1. Requirements analysis (condensed)

OZRAN is a **non-custodial** Solana platform. Every value-moving action is built as a
transaction that the user's wallet signs. The backend never holds user keys, never signs
on a user's behalf, and never trusts financial numbers sent by the browser: it re-reads
the chain before recording anything.

| Area | Must be real | Honest fallback when unavailable |
|---|---|---|
| Market data | Live data from Jupiter, DexScreener, CoinGecko | Provider status banner + setup steps |
| Token scanner | Reads the mint account, metadata and holders from RPC | Lists each indicator with its limitation |
| Wallet scanner | RPC balances, token accounts, signatures | "Unpriced" instead of invented prices |
| Token creator | Real SPL / Token-2022 transactions (devnet first) | — |
| Launchpad | Project registry, moderation, schedule, eligibility | Participation/claims shown as **Unavailable** until an audited sale program is deployed |
| Vaults | Squads v4 multisig (create, propose, approve, execute) | Watch-only treasuries are labelled *watch-only* |
| Trading | Jupiter swap + trigger (limit) APIs | Devnet: trading disabled with explanation |
| Admin | RBAC, moderation, fees, reports, audit log | — |

## 2. High-level architecture

```
┌──────────────────────────── Browser ─────────────────────────────┐
│ Next.js App Router (React 19, Tailwind v4, Motion, next-intl)     │
│  • Wallet Adapter (Wallet Standard: Phantom / Solflare / Backpack)│
│  • Transaction builders (shared lib, unit-tested)                 │
│  • Signs with wallet ─────────────┐                               │
└───────────────┬───────────────────┼───────────────────────────────┘
                │ HTTPS (same-origin, cookie session, CSRF origin check)
┌───────────────▼───────────────────▼───────────────────────────────┐
│ Next.js server (Node runtime)                                     │
│  /api/auth/*     sessions, wallet SIWS-style nonce, Google OAuth  │
│  /api/rpc/:net   JSON-RPC proxy (method allow-list, rate limit,   │
│                  hides provider keys)                             │
│  /api/market/*   provider abstraction + TTL cache                 │
│  /api/scanner/*  on-chain analysis (RPC + market providers)       │
│  /api/tokens/*   prepare → (wallet signs) → record (verified)     │
│  /api/launchpad/* /api/vaults/* /api/trading/* /api/admin/*       │
│  lib/server: db, session, rbac, audit, rate-limit, validation     │
└───────┬───────────────────┬──────────────────────┬────────────────┘
        │ Prisma (pg adapter)│ fetch                │ fetch
   ┌────▼─────┐      ┌───────▼────────┐     ┌───────▼──────────┐
   │PostgreSQL│      │ Solana RPC      │     │ Jupiter / Dex-   │
   └──────────┘      │ (public/Helius) │     │ Screener / CG /  │
                     └─────────────────┘     │ Birdeye / GT     │
                                             └──────────────────┘
```

**ADR-001: a single Next.js app with Node-runtime route handlers** rather than a
separate backend service. It keeps one deployable, typed contracts are shared, and the
modules sit behind `src/lib/server/*` so they can move to a standalone service later.
Route handlers run on the **Node runtime** (Prisma + `pg`, crypto). See §9 for hosting.

**ADR-002: Solana web3.js v1 for the client.** The Wallet Adapter, `@solana/spl-token`
and the Squads SDK all peer-depend on web3.js v1. We pin `@solana/web3.js@1.99`.

**ADR-003: Custom session layer instead of a hosted auth SaaS.** Wallet sign-in and Google
OAuth share one DB-backed session model. The cookie holds a random 256-bit token; the DB
stores only its SHA-256 hash.

## 3. Module map

| Module | UI route | Server | Library |
|---|---|---|---|
| Landing & public pages | `/`, `/about`, `/roadmap`, `/faq`, `/contact`, `/legal/*`, `/fees`, `/status`, `/docs/*` | — | `components/landing` |
| Auth | `/auth` | `/api/auth/*` | `lib/server/session.ts`, `lib/auth/siws.ts` |
| App shell | `/app/*` | — | `components/shell` |
| Overview | `/app` | `/api/market/*` | |
| Market | `/app/market`, `/app/market/[mint]` | `/api/market/*` | `lib/market/*` |
| Scanner | `/app/scanner/token`, `/app/scanner/wallet` | `/api/scanner/*` | `lib/solana/scan-*.ts` |
| Token Creator | `/app/create`, `/app/tokens/[mint]` | `/api/tokens/*` | `lib/solana/token-builder.ts`, `lib/solana/metaplex.ts` |
| Launchpad | `/app/launchpad/*` | `/api/launchpad/*` | `lib/launchpad/*` |
| Trading | `/app/trade` | `/api/trading/*` | `lib/trading/jupiter.ts` |
| Vaults | `/app/vaults/*` | `/api/vaults/*` | `lib/solana/squads.ts` |
| Portfolio | `/app/portfolio` | `/api/portfolio` | |
| Analytics | `/app/analytics` | `/api/market/*` | |
| Notifications | `/app/notifications` | `/api/notifications` | `lib/server/notify.ts` |
| Settings / Profile | `/app/settings`, `/app/profile` | `/api/me/*` | |
| Admin | `/app/admin/*` | `/api/admin/*` | `lib/server/rbac.ts` |

## 4. Data model

Prisma schema: `prisma/schema.prisma`. The models follow the brief one-to-one:
Users, UserProfiles, Accounts (OAuth links), Sessions, Wallets, WalletSignatures (nonces),
UserSettings, Notifications, Tokens, TokenMetadata, TokenCreations, Projects, Launches,
LaunchParticipants, Contributions, Claims, LiquidityPools, Transactions, TradingHistory,
Watchlists (+ items), WatchedWallets, Vaults, VaultMembers, VaultTransactions,
VaultApprovals, PlatformFees, AdminRoles, AdminPermissions, AuditLogs, ApiKeys,
SystemSettings. LoginEvents is added to support login history.

Rules:
* Money is stored as **strings/Decimal of base units** (`Decimal(40,0)`), never floats.
* Every on-chain artefact stores `network` (`devnet` | `mainnet`) and the signature that
  proved it. `verifiedAt` is set only by the server after reading the chain.
* No column holds a private key or seed phrase. `ApiKeys` stores only SHA-256 hashes.

## 5. API contracts

Every response is JSON: `{ ok: true, data }` or `{ ok: false, error: { code, message } }`.
Input is validated with Zod on the server. The full contract is in `/api/openapi`
(OpenAPI 3.1) and is rendered at `/docs/api`.

## 6. Security boundaries

1. **Keys stay in the wallet.** No endpoint accepts a secret key. A lint test fails the
   build if a request schema contains `secretKey`, `privateKey`, `seed` or `mnemonic`.
2. **Verify, don't trust.** `/api/tokens/record`, `/api/trading/history` and
   `/api/vaults/*/sync` fetch the confirmed transaction and validate signer, program and
   effects before writing.
3. **Session cookies** are `HttpOnly; Secure; SameSite=Lax`, 30-day sliding expiry, and
   revocable per device.
4. **CSRF:** every mutating route checks that `Origin` matches the app origin.
5. **Rate limits** apply per IP and per user, with an in-memory bucket by default and Redis
   (`REDIS_URL`) when running several instances.
6. **RBAC** is permission-based (`admin.users.manage`, `admin.fees.manage`, …) through
   AdminRole → AdminPermission. It is checked in the route handler, never only in the UI.
7. **Audit log** for auth events, admin actions, fee and config changes, and failed
   transactions.
8. **RPC proxy** allows only read methods plus `sendTransaction`/`simulateTransaction`.
   It never signs.
9. **Mainnet guard:** mainnet must be enabled by env (`NEXT_PUBLIC_ENABLE_MAINNET=true`),
   each service on it is opened by name (`NEXT_PUBLIC_MAINNET_SERVICES`), and switching to it
   shows a confirmation dialog.

## 7. Third-party integrations

| Provider | Used for | Key | Notes |
|---|---|---|---|
| Solana RPC (public) | Reads, send, confirm | none | Public RPCs are rate-limited; use Helius/Triton in production |
| Helius | RPC + DAS (NFTs) | `HELIUS_API_KEY` | Optional; enables NFT holdings |
| Jupiter (lite-api) | Token list/search/stats, prices, swap, trigger orders | none (lite) / `JUPITER_API_KEY` (pro) | Mainnet only |
| DexScreener | Pairs, liquidity, txns, boosts | none | ~300 req/min |
| CoinGecko | BTC/ETH/BNB/SOL/USDC/USDT markets, OHLC | `COINGECKO_API_KEY` (demo) recommended | Keyless is heavily rate-limited |
| GeckoTerminal | OHLCV for Solana pools | none | 30 req/min |
| Birdeye | OHLCV / analytics | `BIRDEYE_API_KEY` | Optional alternative chart source |
| Squads v4 | Multisig vaults | none | Program `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` |
| Google OAuth | Sign-in | `GOOGLE_CLIENT_ID/SECRET` | |
| Cloudflare R2 | Logo/banner uploads | `R2_*` | Falls back to local disk in dev |
| SMTP / Resend | Email notifications | `RESEND_API_KEY` | Optional |

## 8. Roadmap (delivery phases)

1. Architecture (this document)
2. Foundation: project, design system, DB, auth, wallet, i18n, themes
3. Landing, app shell, overview, profile, settings, notifications
4. Market data, token scanner, wallet scanner, charts
5. Token Creator (devnet-tested)
6. Launchpad (registry, moderation, configuration; on-chain sale program in `programs/ozran-launchpad`, see programs/README.md; enabled only after audit)
7. Vaults (Squads)
8. Trading (Jupiter)
9. Admin center
10. Tests and security review
11. Deployment

## 9. Deployment

**ADR-004:** Production runs on a Node host (Fly.io, Render, Railway or a VPS) with managed
Postgres behind **Cloudflare** for DNS, CDN, WAF and R2. Cloudflare Workers/Pages through
OpenNext is possible, but there Prisma needs an HTTP driver adapter (Neon/Hyperdrive), and
long-lived WebSockets are not supported. See `docs/DEPLOYMENT.md`.
