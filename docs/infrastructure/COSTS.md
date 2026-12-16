# Infrastructure cost report

Prices change: check each provider's pricing page before deciding. No paid service has been activated in this mission. Detailed on-chain and provider costs: [../COSTS.md](../COSTS.md).

## Today

| Item | Plan in use | Monthly cost |
|---|---|---|
| Cloudflare Workers, Assets, Hyperdrive, cron | Owner's Cloudflare account (plan not visible from the repository) | $0 on the free plan; the Workers Paid plan starts at about $5 |
| Neon Postgres | Free plan (per the backup workflow notes: 6-hour restore window) | $0 |
| Solana RPC | Public endpoints unless `HELIUS_API_KEY` is set | $0 |
| GitHub Actions | Public repository | $0 |
| Data APIs (Jupiter lite, DexScreener, GeckoTerminal, CoinGecko free) | Free tiers | $0 |

## Proposed upgrades (only when the need is measured; each needs owner approval)

| Change | Current limitation | Benefit | Cost | Free/cheaper alternative | Risk of not doing it |
|---|---|---|---|---|---|
| Keyed RPC (e.g. Helius developer tier) | Public RPC is rate limited; sends and scans fail under load | Reliable reads and sends, higher limits | roughly $0–50/month at low volume, usage-based above | Keep public RPC with failover (done) | 502s during busy launches; **required before Mainnet** |
| Neon paid plan | 6-hour restore window; free compute limits | Longer PITR, more compute | usage-based; check Neon pricing | Daily encrypted dump (needs two secrets) | Data loss beyond 6 h if a bad write goes unnoticed |
| Workers Paid | Free-plan request and CPU limits | Higher limits, longer CPU time | about $5/month + usage | Stay on free until limits are hit | Requests rejected at the free-plan daily cap |
| Staging Worker + Neon branch | Changes reach production after CI only | Safe rehearsal of migrations and rollbacks | $0 on free plans | — | Untested rollbacks |
| Log retention / APM | Only recent Worker logs | Longer investigations | varies; free tiers exist | JSON logs + request ids (done) | Harder post-incident analysis |
| External security audit | No independent review | Required before Mainnet | quote from the firm | none | **Mainnet stays blocked** |

One-time costs: the audit (quote from the firm) and Mainnet program deployment rent, paid by the owner's deployer wallet and set by program size.
