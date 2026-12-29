# Launch analytics

- **Code:** `src/lib/launchpad/curve-analytics.ts` (pure, unit tested).
- **API:** `GET /api/launchpad/curves/{address}/analytics?network=&window=1h|24h|7d|all`.
- **UI:** the analytics card on the curve page.

## 1. Data source

**Every figure comes from indexed `Traded` events of the OZRAN program.** These are confirmed, successful transactions, decoded from the program's own log events.

Prices are the curve's reserves after each trade (`vs / vt`). So a candle is exactly what the curve quoted. There is no external price feed and no estimated price.

## 2. What is computed

| Output | How | Label in the UI |
|---|---|---|
| Candles (OHLC, volume, buys, sells) | trades bucketed by window: 1 min (1 h), 15 min (24 h), 1 h (7 d) | verified on chain |
| Summary | volume, trades, buys and sells, unique traders, price change (from the last price before the window), fees | verified on chain |
| Curve positions | net tokens per wallet from curve trades | **Estimate** (wallet-to-wallet transfers are not seen) |
| Top-10 buyers' share | from the positions above | **Estimate** |
| First-block buyers | wallets that bought in the first trade's slot | **Monitoring** |
| Largest holders | `getTokenLargestAccounts` (20) with program accounts (curve vault, pool, lockers) labelled | verified on chain |

## 3. Cost control: caching and rate limits

| Endpoint | Per-IP rate limit (shared store) | Cache |
|---|---|---|
| `GET /api/launchpad/curves` (discovery) | 120 per minute | — (database only) |
| `GET /api/launchpad/curves/{address}` | 120 per minute | live account 5 s, supply 60 s |
| `GET …/trades` | 120 per minute | — (database only) |
| `GET …/analytics` | 60 per minute | 20 s per curve and window |
| `POST …/sync` (after a trade) | 30 per minute | — (only a signature lookup; the chain is the source) |
| `POST …/migrate` (record a user migration) | 10 per minute | — |
| `GET /api/launchpad/locks` | 60 per minute | — |
| `GET /api/launchpad/liquidity` | 30 per minute | 60 s per mint |
| largest holders | — | 60 s per mint |

**The indexer:**
- runs every 5 minutes from the existing Worker cron;
- discovery of new curves (`getProgramAccounts`) is cached for 5 minutes.

**No paid service is used.** The free public RPC endpoints and the existing Postgres database are enough at the current scale. If traffic grows, see `COSTS.md`. A paid RPC would need owner approval.

## 4. Feature status

| Item | Status |
|---|---|
| Candles, summary, positions, top buyers, first-block buyers | Implemented · Unit tested · e2e (page renders for curve A) |
| Caching and rate limits | Implemented · rate-limit store integration tested (`rate-limit-shared.db.test.ts`) |
| Historical data before OZRAN indexed a curve | indexed from the chain on discovery (the cron syncs even migrated curves with no history) |
