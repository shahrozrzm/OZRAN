# Trust Score

- **Code:**
  - `src/lib/trust/score.ts`: the rules. Pure and unit tested.
  - `src/lib/trust/analyze.ts`: on-chain reads.
  - `src/lib/server/trust-ozran.ts`: OZRAN launchpad facts.
- **API:** `GET /api/trust/{mint}?network=`, rate-limited to 10 per minute per client. The cache is shared for 2 minutes, with at most 60 fresh analyses per minute per instance.
- **Page:** `/app/trust/{mint}`. The rules page is `/app/trust`.
- **Background:** `TRUST_AND_SIMULATOR.md` describes the first version. This document lists every factor, including the OZRAN launchpad factors added in this phase.

## 1. Principles

1. The score starts at 100. Each factor can only take points off. The result is clamped to 0–100.
2. **Missing data never adds points and never counts as safe.**
   - A factor without data is `unavailable` with impact 0.
   - If a critical factor is unavailable, the report is marked **incomplete**.
3. Every factor shows:
   - its measured value;
   - the points it took off;
   - its status (`verified`, `estimated` or `unavailable`);
   - its source;
   - a translated explanation of the exact outcome.
4. The score describes detected risk from public data. **It is not a safety rating, an audit or a forecast.** The page says so.

## 2. Factors and points

Risk classes: 80–100 lower, 60–79 moderate, 40–59 elevated, 0–39 high.

| Factor | Points (only ever negative) | Source | Critical |
|---|---|---|---|
| Mint authority | −25 if present | RPC | yes |
| Freeze authority | −20 if present | RPC | yes |
| Token-2022 extensions | permanent delegate −25; transfer hook −15; transfer fee, default state, non-transferable, close authority −5 each (these at most −15 together) | RPC | no |
| Top-10 wallets (program accounts excluded) | >50 % −20; >30 % −10; >15 % −5 | RPC | yes |
| Largest wallet | >20 % −15; >10 % −7; >5 % −3 | RPC | no |
| Program-held share | 0 (shown for context) | RPC | no |
| Creator holding | >10 % −10; >5 % −5 | RPC | no |
| **Creator history (OZRAN)** — new | suspended project −15; sold ≥ 80 % of own curve buys −10; withdrew locked LP −5; no history 0 (neutral, never a bonus) | OZRAN program and records | no |
| Liquidity (USD) | <10k −20; <50k −10; <250k −5 | DexScreener | yes (Mainnet) |
| Liquidity / market cap | <2 % −10; <5 % −5 | DexScreener | no |
| LP burn (Raydium CPMM) | <95 % burned −5. 0 when the LP is held by a live OZRAN lock (scored below instead). | on chain | no |
| **OZRAN curve liquidity** — new | still on curve 0; burned 0; locked until a future date 0; burn below 95 % −5; lock expired (withdrawable) −5; locked LP withdrawn −10 | on chain | no |
| **Vesting locks** — new | declared team/investor share with no OZRAN lock −10; only partly locked −5; covered 0 | OZRAN locker vs declared tokenomics | no |
| Holder count | <100 −10; <1000 −5 | Jupiter | no |
| Metadata | missing or mutable −5 | Metaplex / Token-2022 | no |
| Age (exact only) | <1 day −10; <7 days −5 | RPC | no |
| Trade pattern | ≥50 buys and 0 sells in 24 h −20; low organic score −5 | DexScreener / Jupiter | no |

## 3. OZRAN launchpad factors in detail

`loadOzranFacts` (server) reads the following. Nothing is estimated.

**The curve row** (indexed from the program account). Once the curve has migrated, it also reads the pool's LP state on chain (`liquidityReport`):
- burned share;
- share held by the curve vault;
- unlock time.

A lock is never claimed without that read. If the pool cannot be read, the factor is `unavailable`, not `locked`.

**OZRAN locks for the mint, plus the approved project's declared tokenomics.** These are compared with `compareVesting` (`LIQUIDITY_LOCK_AND_VESTING.md` §3).

**The creator's OZRAN record** (`creatorProfile`). The creator is:
- the curve's `creator` (exact, because it signed `create_curve`); or
- for other tokens, the fee payer of the mint's exact first transaction.

The record only sees OZRAN. Launches on other platforms are never visible, and the text says so.

**If the loader fails,** the report adds the limitation `ozran` and the three factors become `unavailable`.

**Checked on Devnet on the local server against the two migrated test curves:**
- curve A: `ozranLp = burned (99.99 %)`;
- curve B: `ozranLp = locked`;
- both: `creatorHistory = clean (2 launches)`.

## 4. Feature status

| Item | Status |
|---|---|
| Base rules, every factor explained, missing data handling | Implemented · Unit tested |
| OZRAN curve LP, vesting and creator factors | Implemented · Unit tested (every outcome, i18n coverage) · checked against Devnet curves on the local server |
| Portfolio risk (bulk) | uses the base rules only (no OZRAN loader, to bound cost) |
| Independent validation of the weights | Not implemented. The weights are OZRAN's own judgement, published on the rules page. |
