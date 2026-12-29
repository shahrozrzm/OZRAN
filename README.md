# OZRAN

**No empty promises. Just the vision.** · $OZRN

OZRAN is a non-custodial, all-in-one Solana platform: live market data and scanners, a token creator, a moderated launchpad registry, Jupiter trading, Squads multisig vaults, portfolio and analytics, and an admin control center. It ships in English, 中文, Español, العربية and فارسی (both right-to-left) and Русский, with dark and light themes, and installs on phones and desktops as an app (PWA): Android/Chrome shows an **Install app** button, and iPhone/iPad users get Share → Add to Home Screen steps.

- X: <https://x.com/THEOZRAN>
- Telegram: <https://t.me/OZRANOfficial>

## Ground rules the code enforces

- **Keys stay in the wallet.** No endpoint, form or log accepts a seed phrase or a private key. The server returns *unsigned* transactions; the user's wallet signs them.
- **The chain is the source of truth.** Token creations, swaps, authority changes and vault registrations are recorded only after the server reads the confirmed transaction or account from Solana.
- **No browser-supplied money values.** Quotes are fetched again on the server, and fees are computed on the server from the admin fee table. With no fee configured, the fee is zero.
- **No fabricated data.** No hardcoded prices, sample charts or invented signatures. When a provider is down, the UI says so.
- **No safety verdicts.** Scanners show indicators with their limits. Liquidity locks are always shown as *not verified*. Wallet analysis never claims to identify people.
- **Unfinished means unavailable.** Launchpad contributions work on Devnet only; on Mainnet they stay off until the sale program (`programs/ozran-launchpad`) is audited. Roadmap items stay *in progress* until they are released.

## Stack

- **App:** Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, next-intl, next-themes, Motion, Radix UI.
- **Data:** PostgreSQL with Prisma 7 (`@prisma/adapter-pg`). Uploaded images on local disk or any S3-compatible bucket (S3, R2, MinIO).
- **Solana:** `@solana/web3.js`, SPL Token / Token-2022, Metaplex Token Metadata, Wallet Standard adapters, Squads v4 (`@sqds/multisig`), Jupiter Swap and Trigger APIs.
- **Market data:** Jupiter, DexScreener, GeckoTerminal and CoinGecko, plus optional Birdeye and Helius.
- **Tests:** Vitest, LiteSVM (real program binaries, in process) and Playwright.

## Quick start

Requirements: Node.js 22+ and PostgreSQL 14+.

```bash
cp .env.example .env            # fill DATABASE_URL and SESSION_SECRET at minimum
npm install                     # also runs prisma generate
npx prisma migrate deploy       # create the schema
npm run db:seed                 # built-in admin roles (grants nothing)
npm run dev                     # http://localhost:3000
```

To become an administrator, put your wallet address in `ADMIN_WALLETS` before you sign in.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js development, production build, production server |
| `npm run lint` · `npm run typecheck` | ESLint (zero warnings) · `tsc --noEmit` |
| `npm test` | Unit and LiteSVM integration tests (Vitest) |
| `npm run test:e2e` | Playwright end-to-end tests (desktop and mobile) |
| `npm run test:program` | Rust tests of the Launchpad sale program (`programs/ozran-launchpad`, see `programs/README.md`) |
| `npm run i18n:check` | Key, placeholder, ICU-syntax and emptiness checks across all locales |
| `npx tsx scripts/fetch-programs.ts` | Download program binaries for the LiteSVM tests into `.cache/` |
| `npx tsx scripts/gen-openapi.ts` | Regenerate `src/openapi/openapi.json`; a test fails if it is stale |
| `npx tsx scripts/migrate-uploads.ts` | Copy `./uploads` into the configured S3/R2 bucket (idempotent; `--dry-run` first) |
| `npx tsx scripts/gen-icons.ts` | Regenerate the app/home-screen icons in `public/icons/` from the brand mark |
| `npx tsx scripts/devnet-create-token.ts` | Real devnet token creation end to end (needs a funded `DEVNET_SECRET`) |

The LiteSVM integration tests run against the real Metaplex Token Metadata and Squads v4 program binaries. Download them once with `npx tsx scripts/fetch-programs.ts` (read-only mainnet RPC). Without them, those tests are skipped.

## Layout

```
src/app/[locale]/(site)    public pages: landing, about, docs, roadmap, faq, contact, legal, fees, status
src/app/[locale]/app       the application (market, scanner, create, tokens, launchpad, trade, vaults, portfolio, analytics, admin, settings)
src/app/api                JSON API (envelope { ok, data } / { ok:false, error })
src/lib/solana             pure transaction builders and verifiers (tested in LiteSVM)
src/lib/server             session, RBAC, audit, fees, rate limits, RPC, upstream wrappers
src/lib/market             provider clients, caching, health
src/messages               en / zh / es / ar / fa / ru / fr
prisma/schema.prisma       data model
docs/                      architecture, deployment, security, feature report, costs
```

## Documentation

- [docs/README.md](docs/README.md): list of all documentation.
- [docs/MASTER_STATUS.md](docs/MASTER_STATUS.md): current state and next actions. Start here.
- [docs/MASTER_REPORT.md](docs/MASTER_REPORT.md): final engineering report, feature decisions, priorities.
- [docs/OZRAN_TOKEN_HUB.md](docs/OZRAN_TOKEN_HUB.md): the official token page.
- [docs/ROUTE_VERIFICATION.md](docs/ROUTE_VERIFICATION.md): every page and its check.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): module map, data model and decisions (ADRs).
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): production setup and operations.
- [docs/LAUNCH.fa.md](docs/LAUNCH.fa.md): launch checklist (Persian).
- [docs/CLOUDFLARE.fa.md](docs/CLOUDFLARE.fa.md): Cloudflare Workers deployment (Persian). English steps are in DEPLOYMENT.md §9.
- [docs/SECURITY.md](docs/SECURITY.md): threat model and controls.
- [docs/FEATURE_REPORT.md](docs/FEATURE_REPORT.md): what is complete, what is partial and what is not built.
- [docs/COSTS.md](docs/COSTS.md): running-cost notes.
- In-app docs at `/docs`, and the OpenAPI document at `/api/openapi.json`.
