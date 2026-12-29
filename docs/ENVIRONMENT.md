# Environment variables

Checked at commit `da0e780` (2026-12-10).

**Where values live:**
- **Secrets** are kept only as GitHub Actions secrets. The deploy workflow copies them into Cloudflare Worker secrets and prints only their names.
- **Non-secret settings** are GitHub Actions variables or `vars` in `wrangler.jsonc`.
- Nothing secret is in the repository or in any `NEXT_PUBLIC_*` variable. `NEXT_PUBLIC_*` values are compiled into the browser bundle.

## Runtime (Worker)

| Variable | Kind | Set in production? | Purpose |
|---|---|---|---|
| `DATABASE_URL` | Hyperdrive binding in production | yes | Postgres connection |
| `SESSION_SECRET` | secret | build placeholder only; sessions are random DB tokens | Legacy/signing helper |
| `APP_URL`, `NEXT_PUBLIC_APP_URL` | var | yes (`*.workers.dev`) | Origin for links and same-origin checks |
| `NEXT_PUBLIC_ENABLE_MAINNET` | GitHub variable `ENABLE_MAINNET`, read by `scripts/resolve-mainnet-flags.mjs`: unset/empty = `false`, `true`/`false` accepted, anything else stops the deploy | `true` only if the variable is set to `true` (the deploy log and run summary print the value) | Server and UI gate for everything on Mainnet: the network selector, the RPC proxy, and the services below |
| `NEXT_PUBLIC_MAINNET_SERVICES` | GitHub variable `MAINNET_SERVICES`, read by the same script: names separated by commas; unset/empty = none; an unknown name stops the deploy; ignored while Mainnet is off | empty | Server and UI gate per Mainnet service (see below) |
| `NEXT_PUBLIC_LAUNCHPAD_MAINNET` | var (`vars.LAUNCHPAD_MAINNET`) | `false` | Server gate: Mainnet launchpad sale actions return 403 |
| `NEXT_PUBLIC_DEFAULT_NETWORK` | var | `devnet` | Initial network in the UI |
| `NEXT_PUBLIC_LAUNCHPAD_PROGRAM_ID` | var | not set; code default is the Devnet ID `9Zi8…MXW3` | Launchpad program |
| `NEXT_PUBLIC_OZRN_MINT` | var (`vars.OZRN_MINT`) | not set | $OZRN mint; **no Mainnet token exists** |
| `OZRN_TRADING_ENABLED` | var (`wrangler.jsonc`) | not set | Owner authorization for Buy/Sell on `/ozran`; anything but `true` keeps them locked (`OZRAN_TOKEN_HUB.md`) |
| `NEXT_PUBLIC_GOOGLE_ENABLED` | var | see deploy workflow | Show Google sign-in |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | secret | yes | Google OAuth |
| `SOLANA_RPC_MAINNET`, `SOLANA_RPC_DEVNET` | var | not set: with `HELIUS_API_KEY` set, the Helius endpoints are used (`src/lib/env.ts`) | RPC override (server only) |
| `HELIUS_API_KEY` | secret | yes | RPC provider key |
| `JUPITER_API_KEY` | secret | **no** (lite API used) | Jupiter rate limits |
| `COINGECKO_API_KEY`, `COINGECKO_PRO` | secret / var | key yes | Market data |
| `BIRDEYE_API_KEY` | secret | no | Optional market data |
| `PLATFORM_FEE_TREASURY` | var | yes, `DrQADo…Vuwe5` | Default fee treasury; also the treasury lock |
| `FEE_TREASURY_ALLOWLIST` | var | no | Extra addresses (comma-separated) fee rows may use under the lock |
| `ADMIN_WALLETS`, `ADMIN_EMAILS` | secret | wallets yes, emails **no** | Super Admin bootstrap; alert recipients |
| `RESEND_API_KEY`, `EMAIL_FROM` | secret / var | **no** | Email and error alerts (needs a domain) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | secret | **no** | Operations alerts to a Telegram chat (create a bot with @BotFather; the chat id of a private group). Without them, and without `RESEND_API_KEY` + `ADMIN_EMAILS`, alerts are only recorded in Admin → Monitoring. See docs/INCIDENT_RESPONSE.md |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | secret | yes | Web push |
| `STORAGE_DRIVER` (+ `S3_*` when `s3`) | var / secret | `db` (`wrangler.jsonc`) | Uploaded images |
| `RATE_LIMIT_STORE` | var | unset (shared DB limiter) | `memory` turns the shared limiter off |
| `SWIG_EXECUTOR_KEY` | secret | **no** | Copy-trading executor key; automation is off. A JSON array of 64 numbers or the base58 string a wallet exports. `/api/status` shows the executor as down if it does not parse. |
| `HELIUS_WEBHOOK_SECRET` | secret | **no** | Copy-trading webhook (`/api/copy-trade/hook`) answers 404; the one-minute cron alone picks up leader trades. At least 32 random characters. |
| `TELEGRAM_SCAN_BOT_TOKEN` | GitHub secret only | **no** | The Telegram scan bot stays off. The deployment derives `TELEGRAM_SCAN_SECRET` and `TELEGRAM_SCAN_BOT` for the Worker from it. See [TELEGRAM_SCAN_BOT.md](TELEGRAM_SCAN_BOT.md). |
| `COPY_AUTOMATION_NETWORKS` | var | **no** | Which networks may run automation; Mainnet is refused in code regardless |
| `SUPPORT_EMAIL`, `SECURITY_EMAIL`, `LEGAL_ENTITY_NAME`, `LEGAL_ENTITY_ADDRESS`, `LEGAL_ENTITY_REGISTRATION` | var | **no** | Legal pages and contact |
| `NODE_ENV`, `DEBUG` | runtime | — | Standard |

## Scripts and CI only

| Variable | Used by |
|---|---|
| `DEVNET_SECRET`, `DEVNET_RPC` | Devnet scripts (`scripts/devnet-create-token.ts`, `scripts/fetch-programs.ts`); a **Devnet-only** test key in GitHub secrets |
| `NEXT_PUBLIC_STAGING` | Build of the staging copy only: hides it from search engines and labels every page ([STAGING.md](STAGING.md)) |
| `STAGING_URL`, `STAGING_HYPERDRIVE_ID`, `STAGING_DATABASE_URL`, `STAGING_SESSION_SECRET` | "Deploy staging" workflow, in the GitHub environment `staging`; not set yet |
| `NEXT_MINIMAL` | Build patch script for Workers |
| `PRODUCTION_DATABASE_URL` | Deploy workflow (migrations) and the read-only diagnostics workflow |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Deploy and diagnostics workflows |

## Devnet / Mainnet separation

- **One deployment serves both networks.** The user picks the network, and every server route validates the `network` value.
- **Program IDs, the CPMM program and fee rows are per network:**
  - `CPMM[network]` holds the Raydium CPMM program for each network;
  - fee keys are written `key:network`;
  - Jupiter is used on Mainnet only.
- **Mainnet-only risks are gated on the server, not in the UI:**
  - `NEXT_PUBLIC_ENABLE_MAINNET` gates Mainnet as a whole;
  - `NEXT_PUBLIC_MAINNET_SERVICES` opens the services one by one (next section);
  - `LAUNCHPAD_MAINNET` gates Mainnet launchpad sales;
  - `MAINNET_AUTOMATION_ALLOWED = false` blocks Mainnet automation in code;
  - the trading vault has no Mainnet deployment.
- **Services on Mainnet open one by one.** Switching Mainnet on opens none of them. The repository variable `MAINNET_SERVICES` names the open ones, for example `token-creation` or `token-creation,swaps`; then run "Deploy to Cloudflare". Admin → Configuration lists what is open.

  | Name | Opens | Stays possible while closed |
  |---|---|---|
  | `token-creation` | Creating a token | Managing tokens that exist |
  | `swaps` | Jupiter swaps, trades in Raydium pools, new pools | – |
  | `limit-orders` | New limit orders | Seeing and cancelling existing ones |
  | `recurring-buys` | New recurring buys | Seeing and cancelling existing ones |
  | `vaults` | Creating a Squads vault | Proposing, voting and executing in existing vaults |
  | `copy-following` | Following a wallet to copy its trades (needs `swaps`) | Pausing and removing |

  The list lives in `src/lib/mainnet-services.ts` and `scripts/resolve-mainnet-flags.mjs`. Tests: `tests/unit/mainnet-services.test.ts`.
- **To take the site off Mainnet entirely:** set the repository variable `ENABLE_MAINNET` to `false` (GitHub → Settings → Secrets and variables → Actions → Variables) and re-run the "Deploy to Cloudflare" workflow. The deploy writes the same value into `wrangler.jsonc` before building. Set it to `true` to turn Mainnet back on. **Since December 2026 a missing or empty variable means Mainnet OFF** (it used to mean on); an invalid value such as `yes` stops the deploy instead of guessing. `LAUNCHPAD_MAINNET=true` without `ENABLE_MAINNET=true` also stops the deploy. Tests: `tests/unit/mainnet-flags.test.ts`.
