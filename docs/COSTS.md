# Cost notes

These are estimates for planning. Provider prices change, so check each provider's current pricing page before budgeting. Figures marked *measured* were read from the network on 2026-12-25 (Mainnet and Devnet gave the same).

## 1. On-chain costs paid by users

Users pay these from their own wallet. None of it is OZRAN revenue, except the platform fee when one is configured.

| Action | Cost |
|---|---|
| Base network fee | 5,000 lamports (0.000005 SOL) per signature, plus an optional priority fee |
| Mint account rent (82 bytes, SPL) | 0.000541 SOL (*measured*) |
| Token account rent (165 bytes) | 0.000754 SOL (*measured*) |
| Metaplex metadata account (SPL tokens) | 0.001893 SOL rent (*measured*, 607 bytes) **+ 0.01 SOL that Metaplex keeps** as its own fee |
| Token-2022 mint with embedded metadata | about 0.0014 SOL (~450 bytes; varies with the length of name, symbol and address) |
| **Typical SPL token creation** | about **0.0132 SOL** (rent 0.003188, Metaplex 0.01, network 0.00001) + OZRAN fee (now 0.05) = about **0.0632 SOL** |
| **Typical Token-2022 creation** | about **0.0022 SOL** + OZRAN fee (now 0.05) = about **0.0522 SOL**; no Metaplex fee |
| Squads v4 multisig creation | program creation fee currently **0** (*measured* from ProgramConfig) + account rent (a few thousandths of a SOL, depending on member count) |
| Swap (Jupiter, Raydium pool) | network fee + route/DEX fees set by Jupiter and the pools **+ the OZRAN fee, now 0.3 % of the SOL side**. Token to token: no OZRAN fee. Swaps on Mainnet are closed |
| Limit order, recurring buy | network fee + fees set by Jupiter. OZRAN adds none. Closed on Mainnet |

The price page and the token wizard show the full amount with every fee and the total before the user signs. The rent is asked from the network at that moment. The present OZRAN rates are set in Admin → Revenue; the price page is always right, this table is a copy.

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
- **Database:** grows with the audit log, transactions and uploaded pictures. Sign-in records are deleted after 90 days ([DATABASE.md](infrastructure/DATABASE.md)).

## 5. One-off costs before mainnet

- **Independent security audit** of the application. Strongly recommended before handling significant value.
- **Audit of the sale program** (`programs/ozran-launchpad`, ~600 lines of Anchor). Required before enabling launchpad contributions.
- **Legal review** of the Terms, Privacy and Risk pages.

## 6. Items added in the December 2026 round (no paid service was activated)

| Item | Cost | Notes |
|---|---|---|
| Telegram ops alerts | free | A Bot API bot plus a private group, created by the owner |
| Email ops alerts (Resend) | free tier, then usage-based | Needs a verified domain |
| Cloudflare cron (every 30 minutes, faster only while there is work; see `DATABASE_SLEEP.md`) | included in the Workers plan's cron limits | Check your plan's limit on CPU time per invocation |
| Security scans (GitHub Actions) | free minutes on public repositories; billed minutes on private ones | The weekly run plus runs on dependency changes. `cargo install cargo-audit` takes a few minutes per run |
| Fee reconciliation | RPC calls only | Up to 100 `getTransaction` calls per run, started manually from the admin API |
| Production backups (logical dump) | storage for the dump (for example R2 has a free tier) | Owner action, see `docs/SUPPLY_CHAIN.md` §5 |
| Independent audits of the two Anchor programs | **get quotes** | Price depends on the auditor, the scope (~2 programs) and the timeline. No figure is assumed here |
| Raydium CPMM pool creation | a protocol creation fee plus account rent, and the SOL/OZRN liquidity itself | Read the current fee in the Raydium UI. The liquidity is the owner's capital, not a cost, but it is at market risk |
| Legal review | **get quotes** | The questions are listed in `docs/LAUNCH_ROADMAP.md` §3 |
| Centralized-exchange listing | set by the exchange | Not pursued. See `docs/LAUNCH_ROADMAP.md` §1.2 |

## 7. Consolidated view (final audit, 2026-12-12)

Estimates from public price pages, not quotes. **Nothing here has been bought or activated.**

| Item | Free / paid | One-time / recurring | Estimate | Essential for Mainnet? | Needs owner approval |
|---|---|---|---|---|---|
| Cloudflare Workers | Paid plan recommended | Monthly | about $5 + usage | Yes (cron + traffic) | Yes |
| Neon Postgres | Free → paid | Monthly | $0 → about $19+ | Paid tier advised for longer restore window | Yes |
| Solana RPC (e.g. Helius) | Free → paid | Monthly | $0 → about $49+ | Yes at real traffic | Yes |
| Chart data key (e.g. Birdeye) | Paid | Monthly | check provider | No (charts fall back to keyless) | Yes |
| Jupiter API key | Free lite → paid | Monthly | $0 → paid tier | No at small scale | Yes |
| Resend email | Free tier → paid | Monthly | $0 → about $20 | No (Telegram alerts are free) | Yes |
| Domain | Paid | Yearly | about $10–15 | Recommended (email, trust) | Yes |
| Off-site backup storage (e.g. R2) | Free tier | Monthly | about $0 | Yes (restore must be rehearsed) | Yes |
| Hardware wallets for multisig (×3) | Paid | One-time | about $80–200 each | Yes before any Mainnet program | Yes |
| Independent audit (2 programs + executor) | Paid | One-time | usually $10k–$60k+, get quotes | Yes for Launchpad / Vault / automation | Yes |
| Legal review | Paid | One-time | get quotes | Yes for Launchpad and $OZRN | Yes |
| Mainnet program deploys | SOL rent | One-time, refundable on close | about 3–6 SOL per program | Only if Launchpad / Vault go live | Yes |
| $OZRN pool liquidity | Owner capital | One-time | owner decision | Only for $OZRN launch | Yes |
| **Recurring total, small launch** | | | **about $5 – $110 / month** | | |
