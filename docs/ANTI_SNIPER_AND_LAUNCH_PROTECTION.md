# Anti-sniper and launch protection

> **No launchpad can fully prevent bots or MEV, and OZRAN does not claim to.** A determined actor can use many wallets, pay for transaction ordering, or trade through other routes once a pool exists. The rules below make sniping more expensive and visible. They do not make it impossible.

This document separates two kinds of protection:
- **on-chain enforcement:** the program refuses the transaction;
- **off-chain monitoring:** the app only reports what it saw.

## 1. Enforced on chain (program `ozran-launchpad`, `curve_buy` / `curve_sell`)

The creator sets these rules at `create_curve`. They are stored in the curve account and cannot be changed later. Nobody, including OZRAN, can loosen them after creation.

| Rule | Field | Error when broken | Scope |
|---|---|---|---|
| Trading start time | `start_ts` (now − 10 min … now + 30 days) | `TradingNotStarted` | all trades |
| Max SOL per buy | `max_buy_sol` (0 = none) | `MaxBuyExceeded` | whole curve life |
| Max tokens per sell | `max_sell_tokens` (0 = none) | `MaxSellExceeded` | whole curve life |
| Max tokens per wallet | `max_wallet_tokens` (0 = none; checked on the wallet's token account after the buy) | `MaxWalletExceeded` | whole curve life |
| Protection window | `protection_seconds` (0 … 24 h after start) | — | defines the window |
| Per-wallet SOL cap in the window | `protection_max_buy_sol` (tracked in the wallet's `Position.protection_sol`) | `ProtectionWalletLimit` | window only |
| One buy per wallet per slot | `protection_one_buy_per_slot` (`Position.last_buy_slot`) | `OneBuyPerSlot` | window only |
| No selling in the window | `protection_no_sell` | `SellLocked` | window only |
| Slippage bound | `min_tokens_out` / `min_sol_out` | `Slippage` | every trade |

Tests:
- Rust: `launch_protection_limits_are_enforced` and `buy_and_sell_move_exact_amounts_and_fees` in `programs/ozran-launchpad/tests/curve.rs`.
- Client pre-checks: `trade-panel.tsx`. They show the limit before the wallet is asked to sign. The program is still the authority.

**Limits of these rules:**
- Per-wallet rules are per wallet, so many wallets can each buy up to the cap.
- "One buy per slot" stops one wallet from buying repeatedly in the same block, not many wallets buying in it.
- The protection rules apply only on the curve. After migration, trading happens in the Raydium pool, where none of them apply.

## 2. Monitored off chain (labelled "Monitoring" or "Estimate" in the UI)

These figures come from indexed `Traded` events. They are shown on the curve's analytics card (`GET /api/launchpad/curves/{address}/analytics`) and enforce nothing.

| Signal | How | Label |
|---|---|---|
| First-block buyers | distinct wallets that bought in the same slot as the first trade (`firstBlockBuyers`) | Monitoring |
| Top-10 curve buyers' share | net tokens bought on the curve by the 10 largest buyers (`topBuyerShare`). Wallet-to-wallet transfers are not seen. | Estimate |
| Largest holders | the chain's 20 largest token accounts. Program accounts (curve vault, pool, lockers) are labelled. | Verified on chain |
| Creator selling on own curve | creator profile signal (`creatorSold`) | Verified on chain (curve trades only) |

## 3. Shown publicly

**Curve page.** The "Launch protection" card lists:
- every enforced rule and its value;
- whether the window is active and when it ends;
- a fixed "What this does not do" text.

**Discovery page.** "Protected only" filters to curves whose protection window is active.

**Trust Score.** It does not add points for protection. Protection is a launch rule, not a property of the token.

## 4. Feature status

| Item | Status |
|---|---|
| Start time, buy, sell and wallet caps, protection window rules | Implemented · Unit tested (every limit) · Devnet verified: an over-cap buy in the protection window was refused (`ProtectionWalletLimit`) and a sell in the no-sell window was refused (`SellLocked`); see `TEST_EVIDENCE.md` §3 |
| Client pre-checks and messages, 6 locales | Implemented · e2e tested |
| First-block and top-buyer monitoring | Implemented · Unit tested |
| Full bot and MEV prevention | **Not claimed.** Not possible at this layer. |
