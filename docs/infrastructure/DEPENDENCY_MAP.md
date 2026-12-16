# Service dependency map

| Dependency | Used for | Required? | Failure behaviour | Credential |
|---|---|---|---|---|
| Cloudflare Workers + Assets | Hosting, CDN, cron | Yes | Site down | `CLOUDFLARE_API_TOKEN` (GitHub secret, deploy only) |
| Cloudflare Hyperdrive | Pooled DB connections | Recommended | Falls back to `DATABASE_URL` | Binding in `wrangler.jsonc` |
| Neon Postgres | All accounts, records, limits, audit | Yes | Readiness 503; API 5xx for DB routes; static pages OK | `DATABASE_URL` (Worker secret) |
| Solana RPC (Helius or `SOLANA_RPC_*`) | Chain reads and sends | Yes | Reads fail over to public RPC; sends return 502 | `HELIUS_API_KEY` (optional) |
| Public Solana RPC | Fallback reads | No | — | None |
| Jupiter | Prices, tokens, swap/limit/DCA building | For trading | 502 naming Jupiter; UI shows the error | `JUPITER_API_KEY` (optional) |
| DexScreener, GeckoTerminal | Pairs, candles | For market pages | Last good copy, then 502 | None |
| CoinGecko | Market overview | For market pages | Last good copy, then 502 | `COINGECKO_API_KEY` (optional) |
| Resend | Email alerts | Optional | Alert recorded, email skipped | `RESEND_API_KEY` |
| Telegram | Operator alerts | Optional | Skipped | `TELEGRAM_BOT_TOKEN` |
| Web Push (VAPID) | Browser notifications | Optional | Skipped | `VAPID_*` |
| Google OAuth | Google sign-in | Optional | Wallet sign-in still works | `GOOGLE_CLIENT_*` |
| GitHub Actions | CI, deploy, backups, uptime | Yes for releases | No deploys; site keeps running | Repository secrets |

Background jobs and what they depend on:

| Job | Schedule | Depends on | Guard |
|---|---|---|---|
| price-alerts | 5 min | DB, market data | each alert is switched off atomically when it fires, so it fires once |
| monitor + retention | 5 min | DB, RPC | idempotent checks; bounded deletes |
| curves | 5 min | DB, RPC | no lease needed: rows are idempotent upserts copied from chain state |
| copy-automation | 1 min | DB, RPC, executor key | lease per network |
| webhooks | 1 min | DB, receivers | per-delivery claim, backoff, auto-off |
