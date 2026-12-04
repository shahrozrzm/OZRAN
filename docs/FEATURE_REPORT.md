# Feature completion report

Status as of 2026-12-03, branch `claude/ozran-build`.

**Legend**
- **Complete:** implemented, wired to real data or real on-chain programs, and verified (see the *Evidence* column).
- **Partial:** usable, with stated limits.
- **Not built:** intentionally unavailable and labelled as such in the UI.

Nothing in the product presents a *Partial* or *Not built* item as live.

## Verification summary

| Check | Result |
|---|---|
| `npm run typecheck` | passes |
| `npm run lint` | 0 errors, 0 warnings |
| `npm test` (Vitest: unit + LiteSVM integration) | 43 pass (1 skipped without a live S3 endpoint; passes against moto) |
| `npm run test:e2e` (Playwright: desktop + mobile, incl. 360/390px layout audit of 22 routes in 4 locales) | 99 tests pass |
| `npm run i18n:check` | key, placeholder and ICU-syntax checks across en/zh/es/ar/fa/ru; 0 problems |
| OpenAPI spec | generated from routes; a test enforces sync |

The LiteSVM integration tests run the **real** Metaplex Token Metadata and Squads v4 program binaries, downloaded from mainnet by `scripts/fetch-programs.ts`.

## Modules

| Module | Status | Evidence / notes |
|---|---|---|
| **Brand, design system, themes** | Complete | Dark-first metallic system, light theme, reduced motion, RTL; the chart palette passed the dataviz validator |
| **Auth: wallet (SIWS) and Google** | Complete | Single-use nonce, hashed sessions, PKCE. Wallet linking, session management and login history. e2e sign-in test |
| **Overview dashboard** | Complete | Live SOL balance and price, recent activity |
| **Market data** | Complete | Jupiter, DexScreener, GeckoTerminal and CoinGecko, with provider health. Charts offer only provider-supported timeframes; 1m–1M needs Birdeye |
| **Token scanner** | Complete | Mint, authorities, Token-2022 extensions, metadata, holders, pools. Indicators carry no safe/unsafe verdict. Checked against Bonk on mainnet |
| **Wallet scanner** | Complete | Holdings, value, activity, frequency. Makes no identity claims. Matched a live wallet (about $58.8k) |
| **Watchlists and tracked wallets** | Partial | Lists and tracking work. Activity *alerts* for tracked wallets are not built, and the UI says so |
| **Token Creator** (6-step wizard, SPL / Token-2022) | Complete* | Builder passes 6 LiteSVM tests against real Metaplex; verification is unit-tested. Authorities are never auto-revoked. *A real devnet run still needs a funded key (`DEVNET_SECRET`): the public faucet was closed during development |
| **Token management** | Complete | Revoke mint/freeze, make immutable, edit mutable metadata. All verified on-chain before recording |
| **Launchpad registry** | Complete | Drafts, tokenomics/roadmap/team, on-chain mint check at submit, moderation, featuring, live token and pool data. Exercised end to end on the dev server |
| **Launchpad sales** (contribute / claim / refund) | Partial | On-chain sale program written and tested (`programs/ozran-launchpad`: escrow, soft/hard caps, per-wallet limits, refunds, vesting; 11 Rust tests against the real SPL Token program). **Not audited, not deployed**, so contributions stay disabled in the app and launch parameters remain informational |
| **Liquidity** | Partial | Read-only DexScreener pools. Lock status is always "not verified". OZRAN does not create or lock pools |
| **Trading: swaps** | Complete | Jupiter quote → server re-quote → unsigned transaction → simulation → wallet signature → on-chain verification. Delta parsing tested on a real swap fixture |
| **Trading: limit orders** | Complete | Jupiter Trigger create, cancel and list. The server only relays transactions the user has already signed |
| **Trade history** | Complete | Verified records, CSV export |
| **Vaults** (Squads v4) | Complete | Create, propose, vote, execute. LiteSVM test: 2-of-3 flow, outsider vote rejected. A real mainnet multisig was imported read-only; a non-member import is refused |
| **Portfolio** | Complete | Aggregated across linked wallets; unpriced tokens are not estimated |
| **Analytics** | Complete | Market structure from live data; personal activity from verified records |
| **Notifications** | Partial | In-app: transactions, token creation, security, project and vault events. Email via Resend when configured. Price alerts and launchpad notifications are **not built** (their toggles are disabled) |
| **Settings and profile** | Complete | Profile, wallets, sessions, security, appearance, language, notifications, trading defaults |
| **Admin Control Center** | Complete | Overview, users (restrict/suspend), RBAC roles, fee schedule with limits, moderation queue, reports with CSV, audit log with CSV. Safeguards were tested through the API |
| **Fees** | Complete | Server-side, zero by default. Only the token-creation fee is wired. The public `/fees` page reads the live configuration |
| **Public pages** | Complete | About, Docs (10 guides), Roadmap, FAQ, Contact, Terms/Privacy/Risk, Launchpad Project Terms, Acceptable Use, Cookies and Local Storage (**drafts pending legal review**), Fees, Status (live checks) |
| **i18n** (en / zh / es / ar / fa / ru) | Complete* | All keys translated into Chinese, Spanish and Arabic; Persian (RTL) and Russian translate everything except the legal documents, which are shown in English, marked `lang="en"` and left-to-right, with a notice; only brand and technical terms (Launchpad, Devnet, SPL Token…) stay in English. Arabic is RTL, with code fragments isolated as LTR. A Vitest test enforces key, placeholder and ICU validity. *AI-translated: needs native-speaker review before launch |
| **Installable app (PWA)** | Complete | Web manifest with any/maskable icons and shortcuts; iOS home-screen meta and icon; Install button (Android/Chrome prompt, iOS instructions) in 4 languages; safe-area padding for notches and home bars; service worker caches only static build files and an offline page, never `/api` or wallet/RPC traffic. Tested offline against a production build |
| **Public developer API** (API keys, webhooks) | Not built | The internal API is documented in OpenAPI. Public keys are on the roadmap |

## Decisions made where the brief was silent

1. **Sale contract before audit.** The sale program exists but is not deployed or wired into the app. Launches store planned parameters only until an independent audit is done; accepting contributions without one would put user funds at risk.
2. **Fees.** No fee row means zero. Only fees wired into a flow are editable, with guard rails (10 SOL / 5%).
3. **Roadmap.** Built-but-unreleased work stays *in progress*; *done* means released to production users.
4. **Uploads** keep one stable URL (`/api/uploads/{name}`, embedded on-chain) whatever the storage: local disk by default, or any S3-compatible bucket (S3, R2, MinIO). The bucket stays private and the app serves the files.
5. **Rate limiting** is in-memory per instance; edge or shared limiting is recommended for multi-instance deployments.
6. **Launchpad Project Terms acceptance.** Owners must tick acceptance of the current terms version at every submission; the API rejects submissions without it, and the accepted version and time are stored on the project and in the audit log. Bump `LAUNCHPAD_TERMS_VERSION` (`src/lib/launchpad/terms.ts`) when the text changes materially.
7. **Offline behaviour.** The installed app shows an offline page instead of cached prices or balances: stale financial numbers could mislead a trade.

## Outstanding before a production launch

- Real devnet token-creation run with a funded key, then a small mainnet test.
- Build the sale program to SBF (`anchor build`), deploy it to devnet, wire the Launchpad UI to it, then an independent audit before any mainnet use.
- External security audit; a full CSP at the edge.
- Legal review of all legal documents (Terms, Privacy, Risk, Launchpad Project Terms, Acceptable Use, Cookies).
- Choose upload storage for production (an S3/R2 bucket or a persistent volume).
- Native-speaker review of the zh/es/ar/fa/ru translations; translate the legal documents into Persian and Russian.
