# Trust Score and Launch Simulator

Two read-only features. Neither signs, sends or builds a transaction, holds funds, or needs a new secret, environment
variable or database migration.

## 1. OZRAN Trust Score (`/app/trust`, `/app/trust/[mint]`)

A rule-based report of **detected risk** for a Solana token mint. It is not a safety rating, a recommendation or a
forecast, and the page says so.

### Data flow
- `GET /api/trust/{address}?network=devnet|mainnet` → `src/app/api/trust/[address]/route.ts`
  - The address is validated as a base58 public key, and the network is validated against the allow-list. If either is invalid, the route returns 400.
  - The route returns 404 when the address is not a token mint on that network.
  - Rate limits:
    - 10 requests a minute per client, counted in a bucket shared across instances.
    - 60 fresh analyses a minute per instance, counted only on a cache miss. This protects the public RPC.
  - The cache lasts 120 s and is shared through the edge cache. Errors are never served stale.
- `src/lib/trust/analyze.ts` reuses the existing token scanner (`scanToken`: mint, metadata, top 20 accounts, creation, market and pairs). It adds two reads:
  - Creator: the first signer of the mint's first transaction. This is only read when that transaction is known exactly, meaning the mint has fewer than 1000 signatures.
  - LP burn: for the deepest Raydium CPMM pools listed for the token, after checking that the pool account is owned by the CPMM program.
    - Formula: `burned = lpSupply − circulating LP − 100`. The CPMM keeps 100 units unminted, so they are not counted as burned.
    - Lockers run by third parties are **not** verified.
- `src/lib/trust/score.ts` holds the scoring rules. It is pure code and is unit-tested.

### Formula
`score = clamp(0, 100, 100 + Σ impact)`. Every impact is 0 or negative.

| Factor | Rule | Source / status |
|---|---|---|
| Mint authority | −25 if present | RPC, verified, critical |
| Freeze authority | −20 if present | RPC, verified, critical |
| Token-2022 extensions | permanentDelegate −25, transferHook −15; transferFee / defaultAccountState / nonTransferable / mintCloseAuthority −5 each (max −15) | RPC, verified |
| Top-10 wallets | >50% −20, >30% −10, >15% −5 (program-owned accounts excluded) | RPC, verified, critical |
| Largest wallet | >20% −15, >10% −7, >5% −3 | RPC, verified |
| Held by programs | info only | RPC |
| Creator holding | >10% −10, >5% −5 (only when the creator is known) | RPC |
| Creator history | always unavailable (needs a full history index) | — |
| Pool liquidity | <$10k −20, <$50k −10, <$250k −5 | DexScreener/Jupiter, estimated, critical |
| Liquidity / market cap | <2% −10, <5% −5 | estimated |
| LP burn (CPMM only) | <95% burned −5 | on-chain, verified |
| Holder count | <100 −10, <1000 −5 | Jupiter, estimated |
| Metadata | missing or mutable −5 | verified |
| Age | <1 day −10, <7 days −5 (exact creation date only) | RPC |
| Trade pattern 24 h | ≥50 buys and 0 sells −20; organic score <20 −5 | estimated |

Classes:

| Score | Class |
|---|---|
| 80–100 | Lower detected risk |
| 60–79 | Moderate detected risk |
| 40–59 | Elevated detected risk |
| 0–39 | High detected risk |

Unavailable data has an impact of 0 and is labelled "Unavailable". If any critical factor is unavailable, the report is
marked **incomplete** and the score is labelled provisional. Devnet has no market data, so Devnet reports are always
incomplete.

## 2. Launch Simulator (`/app/simulator`)

This tool is **simulation only**. It runs in the browser using `src/lib/sim/launch.ts`. The function `POST /api/simulator` runs the same engine on the
server for the exported JSON report.
- Rate limit: 60 runs a minute per client.
- Maximum body size: 4 KB, checked on the bytes actually read.
- The route does not access the chain or the database.

### Validation
- Allocations (creator, community, marketing, team) must add up to exactly 100.
- No negative or non-numeric values are accepted.
- Integer fields: buyers (1–10,000), vesting months (0–120) and fee (0–1000 bps).
- Upper limits: supply ≤ 1e15 and SOL amounts ≤ 1e7.
- Supply, price and both liquidity amounts must be greater than 0.
- Pool tokens must not exceed the community allocation.
- The pool's opening price (SOL ÷ tokens) must be within 1% of the entered price.

### Formulas (constant product, fee taken from the input)
- Buy: `eff = solIn·(1−fee)`, `out = y·eff/(x+eff)`. Sell: the mirror of the buy.
- Price impact is the change in spot price: `spot_after/spot_before − 1`. Slippage is the average execution price against the spot price before the trade, fee included.
- Market cap uses the supply circulating at launch. FDV uses the total supply. `liquidity ratio = 2·poolSOL / market cap`.
- Selling enough to drain d% of the pool's SOL takes `(x·y/(x·(1−d)) − y)/(1−fee)` tokens.
- Scenarios scale the buy and sell volumes you enter. Trades alternate buy and sell, split across the buyers, for at most 200 rounds. Each sell is capped at 99% of the pool.

  | Scenario | Buys | Sells |
  |---|---|---|
  | Conservative | ×0.5 | ×1.5 |
  | Balanced | ×1 | ×1 |
  | Aggressive | ×2 | ×0.5 |

- Vesting: creator and team tokens unlock linearly each month. Community and marketing tokens are unlocked at launch.
- Warnings:
  - The pool is worth less than 10% of the market cap.
  - The pool holds less than 10 SOL.
  - Insiders hold more than 30%.
  - Insiders hold more than 10% and vesting is shorter than 6 months.
  - Insider tokens alone can drain 50% of the pool.
  - A 1 SOL buy moves the price more than 10%.
  - The price falls more than 50% in the conservative scenario.

### Not modelled
- Other traders, arbitrage and MEV.
- Routing, fee tiers and real DEX execution (Raydium or others).

The page and the export state this.

## Files
- New:
  - `src/lib/trust/{score,analyze}.ts`
  - `src/app/api/trust/[address]/route.ts`
  - `src/components/trust/{trust-home,trust-report}.tsx`
  - `src/app/[locale]/app/trust/{page,[mint]/page}.tsx`
  - `src/lib/sim/launch.ts`
  - `src/app/api/simulator/route.ts`
  - `src/components/simulator/launch-simulator.tsx`
  - `src/app/[locale]/app/simulator/page.tsx`
  - `tests/unit/{trust-score,launch-sim}.test.ts`
  - `tests/e2e/trust-simulator.spec.ts`
- Changed:
  - `src/components/shell/nav-config.ts` (two navigation entries)
  - `src/components/charts/simple-charts.tsx` (MultiLine chart, "other" slice, screen-reader tables wrapped so they cannot widen the page)
  - `src/lib/server/rate-limit.ts` (`sim` limited per instance)
  - `scripts/gen-openapi.ts` and `src/openapi/openapi.json`
  - `src/messages/*.json` (all 6 locales)

## Limitations
- Only the 20 largest token accounts are read.
- Program-owned accounts are identified by address type only.
- The creator is known only for mints with fewer than 1000 signatures.
- Creator history is not scored.
- LP locks held by third-party lockers are not verified.
- Market data is an estimate from DexScreener and Jupiter.
