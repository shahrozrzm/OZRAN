# Cost notes

These are estimates for planning. Provider prices change, so check each provider's current pricing page before budgeting. Figures marked *measured* were read from mainnet on 2026-12-03.

## 1. On-chain costs paid by users

Users pay these from their own wallet. None of it is OZRAN revenue, except the platform fee when one is configured.

| Action | Cost |
|---|---|
| Base network fee | 5,000 lamports (0.000005 SOL) per signature, plus an optional priority fee |
| Mint account rent (82 bytes, SPL) | 0.00107 SOL (*measured*) |
| Token account rent (165 bytes) | 0.00149 SOL (*measured*) |
| Metaplex metadata account (SPL tokens) | about 0.0041 SOL (*measured*, 679 bytes) |
| Token-2022 mint with embedded metadata | about 0.0029 SOL (*measured*, ~450 bytes; varies with name/symbol/URI length) |
| **Typical SPL token creation** | about **0.0067 SOL** (mint, metadata and the creator's token account) + network fee + platform fee if set |
| **Typical Token-2022 creation** | about **0.0044 SOL** + network fee + platform fee if set |
| Squads v4 multisig creation | program creation fee currently **0** (*measured* from ProgramConfig) + account rent (a few thousandths of a SOL, depending on member count) |
| Jupiter swap / limit order | network fee + route/DEX fees set by Jupiter and the pools. OZRAN adds none |

The token wizard shows the exact rent for the chosen configuration (fetched live) before the user signs.

## 2. Infrastructure (operator)

| Item | Small launch | Notes |
|---|---|---|
| App hosting (1–2 Node instances) | ~$10–50 / month | Any Node 22 host. Uploads need a persistent volume or object storage |
| Object storage for uploads (optional) | ~$0–1 / month at small scale | Images are at most 2 MB. Cloudflare R2 has no egress fees and a free tier; S3 bills storage, requests and egress |
| Managed PostgreSQL | ~$15–50 / month | Small instance with backups. Data volume is modest (records, not chain data) |
| Dedicated Solana RPC | ~$0–50 / month free/developer tier; ~$50–500 / month at production traffic | **The main cost driver.** Public RPC endpoints are not suitable for production |
| Domain + TLS | ~$1–2 / month | TLS usually free (e.g. Let's Encrypt or the host) |
| Email (Resend) | free tier, then usage-based | Optional |

## 3. Data providers

| Provider | Without a key | With a key |
|---|---|---|
| Jupiter (prices, tokens, swaps, trigger) | lite-api, rate limited | Paid tiers raise limits |
| DexScreener (pairs) | Free, rate limited | — |
| GeckoTerminal (candles) | Free, rate limited | — |
| CoinGecko (major assets) | Very limited keyless | Demo (free) and paid plans |
| Birdeye (1m–1M candles for any token) | Not used | Paid plans; enables every chart timeframe |
| Helius (RPC) | Not used | Free developer tier; paid for production |

OZRAN caches provider responses for 20 s–5 min per instance, which keeps request volume roughly proportional to the number of instances rather than to users.

## 4. Costs that scale with users

- **RPC requests:** scans, balances, portfolio, verification and transaction status. Grows with active users; usually the first bill to rise.
- **Market requests:** mostly bounded by the cache, so it grows with the number of instances and distinct tokens viewed rather than with users.
- **Database:** grows with audit and login events. Archive old `AuditLog` and `LoginEvent` rows periodically if needed.

## 5. One-off costs before mainnet

- **Independent security audit** of the application. Strongly recommended before handling significant value.
- **Audit of the sale program** (`programs/ozran-launchpad`, ~600 lines of Anchor). Required before enabling launchpad contributions.
- **Legal review** of the Terms, Privacy and Risk pages.
