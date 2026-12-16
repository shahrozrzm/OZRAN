# Master mission — Phase 1 baseline report

Date: 2026-12-16 · Branch `claude/ozran-build` · Baseline commit `e9c3cb4`

This report records the platform's state **before** the master-mission changes. Each item names its evidence. "Verified" means an automated test or on-chain run in this repository checks it. It does **not** mean externally audited. **Nothing in OZRAN has had an independent security audit.**

## 1. Repository inventory

| Area | Count / facts |
|---|---|
| Pages (App Router, 6 locales) | 60 page routes under `src/app/[locale]` |
| API routes | 145 `route.ts` files under `src/app/api` |
| Database models (Prisma, Postgres) | 57 models |
| Solana programs | `ozran-launchpad` (sale, bonding curve, CPMM migration, locker) and `ozran-trading-vault`. Both deployed on **Devnet only**. |
| Workflows | 12: deploy, browser matrix, Devnet evidence, launchpad and vault Devnet deploys, Mainnet launchpad (manual, gated), verifiable build, security scans, uptime monitor, DB backup, diagnostics, Squads rehearsal |
| Docs | 51 files in `docs/` before this mission |
| Animation library | `motion` 14 (already a dependency), with a global `MotionConfig` that respects the user setting and `prefers-reduced-motion` |
| Locales | en, fa, ru, zh, es, ar: 3,857 keys, i18n checker reports 0 problems |

## 2. Baseline test results (actually executed on 2026-12-16)

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | 0 errors |
| ESLint (whole repo) | `npm run lint` | exit 0, no findings |
| Production build | `npx next build` | success |
| Unit + integration | `npx vitest run` | 102 files · 541 passed · 1 skipped · 0 failed |
| Rust programs | `cargo test --workspace` | 13 suites · 92 passed · 0 failed |
| i18n | `npm run i18n:check` | 0 problems |
| Dependency audit (prod) | `npm audit --omit=dev` | 0 high/critical · 7 moderate (all `stream-json` ≤ 3.5.0, pulled in by `@solana/web3.js` → `jayson`) |
| E2E (Chromium desktop + mobile smoke, against `next start`) | `npx playwright test --trace off` | 179 passed · 0 failed (first attempt failed because the local Postgres had stopped; re-run after restart) |
| CI on `e9c3cb4` | GitHub Actions | Deploy to Cloudflare ✅ · Browser matrix (Firefox, WebKit) ✅ |
| Devnet evidence | workflow `devnet-evidence.yml` | run 49820079435 ✅ (pool-squat recovery, part S) |

## 3. Feature classification

Legend: **V** existing and verified · **E** existing, not verified by automated tests · **P** partially implemented · **N** new implementation required · **B** blocked by a dependency · **O** awaiting owner approval · **A** awaiting independent audit.

| Module | Class | Evidence / gap |
|---|---|---|
| Homepage | V | e2e smoke (desktop + mobile), CI browser matrix |
| Token Creator | V · A | integration tests, Devnet evidence, finalize/expire race tests |
| Launchpad — fixed-price sale | V · A | Rust tests (21), Devnet evidence |
| Launchpad — bonding curve, graduation, CPMM migration | V · A | Rust tests, Devnet evidence including pool-squat recovery |
| Launch builder (curve create) | P | One long form using the program's real maths. **Missing:** step-by-step wizard, beginner/advanced modes, templates, saved form state, transaction simulation before signing, network-fee/rent estimate, pre-launch risk analysis. |
| Launch protection (on-chain) | V | start time, max buy, max wallet, protection budget, one buy per slot, no-sell window: Rust tests + Devnet. Max sell is supported by the program but the form always sends 0. |
| Real-time launch monitor | V | curve analytics from program events, e2e tested; polling + cache (no websockets, by cost choice) |
| Multi-DEX migration | P | Raydium CPMM only. Meteora DBC / DAMM v2: **N** (design only) |
| Liquidity tools / proof of liquidity | V | on-chain LP burned/locked reads; third-party lockers shown as unverified |
| Locker / vesting | V · A | Rust + Devnet |
| Trading interface (Jupiter swap, limit, DCA) | V | integration tests, e2e |
| Trading Vault | V · A | Rust tests, Devnet |
| Copy trading | V | integration tests, Devnet stage C |
| Wallet scanner / wallet intelligence | E | page and API exist; unit tests for parts only |
| Market data | V | e2e chart and market tests |
| Launch radar, unlock tracker, portfolio risk | V | e2e `intel.spec.ts` |
| Trust Score / Simulator | V | unit + e2e |
| Governance | P | proposals + wallet votes exist; binding/non-binding status not stated in the UI |
| Creator Studio | P | `/app/launchpad/mine` lists fixed-price **projects only**. No single dashboard for a creator's tokens, curves, locks, fees and history. |
| Launch templates | N | none |
| Public project profile | P | project pages exist; curve tokens have no project profile link-up |
| Transaction Center | P | trade history, fee receipts and the token-creation ledger are separate pages. No single view of pending / confirmed / failed. |
| Watchlist, price alerts, watched wallets | V | e2e + push alerts |
| Portfolio | P | balances and value; realized/unrealized P&L **N** |
| Fee calculator | P | swap fee and platform fee shown; network fee / rent estimates missing in the launch builder |
| Launch Intelligence (pre-launch) | N | Trust Score analyses live tokens only; nothing analyses a launch **configuration** before signing |
| Security / Trust Center | P | `/transparency` and `/status` exist. No incident history; no single security-status page. |
| Admin audit logs | V | hash-chained `AuditLog`, integration tests |
| Incident history | N | none |
| Developer API | P | `openapi.json` and public read APIs exist; `ApiKey` model exists but **is not used by any route** |
| Outbound webhooks | N | only inbound copy-trade signal webhooks exist |
| Referral system | N | none |
| Admin panel, finance dashboard, roles | V | integration tests (permissions, CSV, audit) |
| Moderator tools | P | `admin.projects.moderate` permission and review flow; no separate moderator role preset |
| Support system | V | e2e `support.spec.ts` |
| Notifications (in-app, web push) | V | tests; email/Telegram ops alerts need credentials (**B**) |
| Auth (SIWS, Google), sessions | V | integration tests incl. replay, suspended users |
| Roadmap page | P | static list of 7 stages with 3 statuses (`src/lib/roadmap.ts`). Must be rebuilt with 7 statuses and 24 categories. |
| Backups | B · O | workflow exists and restores into a scratch Postgres, but **every scheduled run fails**: the `PRODUCTION_DATABASE_URL` and `BACKUP_PASSPHRASE` secrets are not set. Restore has therefore **not** been proven against production data. |
| Monitoring | P | uptime workflow (green), `/api/status`, ops alerts, error events. No correlation IDs; structured logging only in parts. |
| Mainnet | O · A | gate off by default; programs not on Mainnet |

## 4. Architectural risks and dependencies

1. **Public Devnet RPC rate limits** (HTTP 429) already interrupt long Devnet runs. A keyed RPC needs the owner (cost).
2. **Single database** (Neon free plan). Backups are blocked on owner secrets.
3. **Cloudflare Workers runtime**: Node-only APIs and the Node `proxy.ts` are not reliable there. Middleware must stay on the edge runtime.
4. **No staging environment**: production is the only deployed web target. Load tests must not run against it without approval.
5. **`stream-json` advisory** (moderate) inside `@solana/web3.js`. Input comes only from configured RPC providers; low practical risk. Tracked, not patched.
6. **Postgres in the dev container stops on its own** during long runs; restart before trusting DB test failures.

## 5. Prioritized engineering checklist

Ordered by the mission's execution strategy.

| # | Priority | Item | Phase |
|---|---|---|---|
| 1 | Security / financial | No open Critical/High findings (F-01…F-14 fixed and verified). Keep the Mainnet gate tests green. | 11, 18 |
| 2 | Broken | Backups failing: owner sets two secrets, then a restore test is run and recorded | 13 |
| 3 | Incomplete | Roadmap rebuild (7 statuses, 24 categories, evidence per item) | 17 |
| 4 | Core workflow | Launch wizard: steps, beginner/advanced, templates, saved state, simulation, fee and rent estimate, pre-launch intelligence, max-sell setting | 2, 3.1, 4.4, 5 |
| 5 | Core workflow | Creator Studio: one dashboard for tokens, curves, sales, locks | 3 |
| 6 | Core workflow | Transaction Center: one view of pending / confirmed / failed | 4.1 |
| 7 | Reliability | Health endpoint for probes, request IDs in logs and error responses | 15, 22 |
| 8 | Trust | Security Center page with incident history | 6 |
| 9 | Ecosystem | Developer API keys (use the existing `ApiKey` model), outbound webhooks, referral tracking with no monetary rewards | 8 |
| 10 | UX | Motion system review on touch devices, reduced motion, focus | 7, 14 |
| 11 | Docs | Infrastructure docs, cost report, final report | 19, 21, 22 |

Items that need the owner are listed in `MISSION_REPORT.md` §24.
