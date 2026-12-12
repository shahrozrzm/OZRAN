# Bonding curve — specification

- **Program:** `ozran-launchpad`, ID `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3` (Anchor 0.32.1).
- **Source:**
  - `programs/ozran-launchpad/src/curve.rs`: instructions and accounts.
  - `curve_math.rs`: integer math.
  - `errors.rs`: `CurveError`, codes 7000 and up.
- **Client mirror:** `src/lib/launchpad/curve.ts`. It mirrors the program's math, account layouts and instruction data byte for byte. The cross-checks are in `tests/unit/curve-client.test.ts`.
- **Status:**
  - Implemented, unit tested (Rust and TypeScript), Devnet verified (see `TEST_EVIDENCE.md`).
  - **Requires audit:** not independently audited.
  - **Mainnet:** not deployed. The app's Mainnet gate `NEXT_PUBLIC_LAUNCHPAD_MAINNET` is off by default.

## 1. Model

A virtual constant-product curve:

```
price(vs, vt) = vs / vt                  (lamports per base unit)
buy:  tokens_out = vt · sol_in / (vs + sol_in)          (floor)
sell: sol_out    = vs · tokens_in / (vt + tokens_in)    (floor)
```

The curve state holds four reserves:

| Reserve | Meaning |
|---|---|
| `vs` | Virtual SOL. It starts at `virtual_sol` and rises with every buy. |
| `vt` | Virtual tokens. It starts at `virtual_token` and falls with every buy. |
| `real_sol` | SOL actually held for buyers. |
| `real_token` | Tokens still for sale. |

Rules:
- Both "virtual" amounts set the starting price and the curve's depth. They are not deposits.
- All arithmetic is `u128` with checked operations. Results that leave the `u64` range fail with `CurveMath`.
- Rounding always favours the curve. Buyers get floor tokens. The SOL needed for an exact token amount is rounded up. Sellers get floor SOL.

### Parameters (`create_curve`)

| Field | Rule (checked on chain, same order as `validateCurveArgs` in the client) |
|---|---|
| `platform_fee_bps`, `creator_fee_bps` | each ≤ 100 (1 %) |
| `virtual_sol`, `curve_supply`, `migration_tokens` | > 0 |
| `virtual_token` | > `curve_supply` |
| `migration_reserve` | ≥ 0.2 SOL (covers Raydium pool creation, about 0.15 SOL, plus rent) |
| `graduation_sol` | ≥ `migration_reserve` + 0.1 SOL |
| tokens sold at the threshold | ≤ `curve_supply` |
| `migration_tokens` | ≥ the tokens the pool needs at the final price, + 1 % |
| `start_ts` | between now − 10 min and now + 30 days |
| `protection_seconds` | 0 … 24 h |
| `lp_lock_seconds` (lock mode) | 1 day … 10 years |
| mint | no mint authority and no freeze authority (`MintNotFixed`); classic SPL Token |

The create page derives `virtual_token` and `migration_tokens` from a few inputs using `deriveCurve`:
- supply share on the curve;
- graduation threshold;
- virtual SOL;
- share sold at graduation;
- reserve.

The derivation solves `tokens_for_sol(vs, vt, G) = s · S` for `vt`.

## 2. Lifecycle

```
ACTIVE ──buy reaches graduation_sol──▶ Graduated (on chain) ──migrate──▶ Migrated
```

- **Buy (`curve_buy(max_sol, min_tokens_out)`).**
  - `max_sol` includes the fees.
  - The buy is capped by the room left to the threshold (`graduation_sol − real_sol`) and by `real_token`.
  - The buy that reaches the threshold switches the curve to `Graduated`.
  - After that, the curve refuses all trades (`NotTrading`).
- **Sell (`curve_sell(tokens_in, min_sol_out)`).** Allowed only while trading. Fees are taken from the gross SOL.
- **Slippage.** Both instructions take a minimum output and fail with `Slippage` if it is not met. The UI defaults to 1 %.
- **Migration (`migrate`).** Permissionless. See `LIQUIDITY_MIGRATION.md`.

The app tracks a finer phase in the database (`CurvePhase`):

| Phase | Meaning |
|---|---|
| `ACTIVE` | Trading on the curve. |
| `THRESHOLD_REACHED` | The threshold is reached; migration has not started. |
| `MIGRATION_PENDING` | A migration attempt is under way. |
| `MIGRATED` | The pool is live. |
| `MIGRATION_FAILED` | An attempt failed; it will be retried. |
| `MANUAL_INTERVENTION` | Automatic attempts are used up. |

Logic: `src/lib/launchpad/curve-phase.ts`, unit tested.

## 3. Fees

- Each fee is charged on the SOL side of every trade and sent in the same instruction:
  - the platform fee goes to `platform_treasury`;
  - the creator fee goes to `creator`.
- Both are fixed at creation. Neither can be changed later.
- **Fix f55db12.**
  - The problem: a fee too small to make a zero-balance recipient rent-exempt would fail the transfer, and with it the trade.
  - The fix: such a fee is not sent. It stays in the curve's SOL vault, and on a buy it is not counted in `real_sol`.
  - Any remaining surplus goes to the creator at migration, with the reserve remainder.
  - So an emptied fee wallet can never halt trading.
  - Test: `an_emptied_creator_wallet_cannot_block_trading` in `programs/ozran-launchpad/tests/curve.rs`.
  - See `SECURITY_REVIEW.md` finding LP-1 for its Devnet deployment status.
- The platform fee used by the app comes from the fee configuration (`curve_trade_bps`, `GET /api/launchpad/curve-config`). It is 0 until the owner configures it.

## 4. Funds and authority

- SOL is held in a system-owned PDA (`["curve_sol", curve]`). Tokens are held in a token account owned by the curve PDA (`["curve_tokens", curve]`).
- There is **no admin instruction**: no pause, no freeze, no withdraw, no parameter change.
- Only four things move funds:
  - a buy;
  - a sell;
  - `migrate`;
  - `withdraw_lp` (lock mode only), which the creator can call only after the lock ends.
- Per-wallet `Position` PDAs (`["position", curve, owner]`) record what each wallet spent, received, bought and sold. They are needed for the protection rules (`ANTI_SNIPER_AND_LAUNCH_PROTECTION.md`).

## 5. Events and indexing

The program emits three events:
- `CurveCreated`;
- `Traded`, which carries the reserves after the trade, fees, trader and timestamp;
- `CurveMigrated`, which carries the pool, LP amount, LP burned or unlock time, pool SOL and tokens, burned tokens and the reserve returned.

The indexer (`src/lib/server/curves.ts`) works as follows:
- it reads signatures for each curve;
- it decodes events from the transaction logs (`parseEventsFromLogs`);
- it stores `CurveTrade` rows (unique by signature and index);
- it updates the curve row from the account itself.

It runs from the 5-minute Worker cron (`/api/cron/curves`) and on demand (`POST /api/launchpad/curves/{address}/sync`, which the UI calls after each trade). Prices on the page come from the curve's own reserves after each trade, never from an external feed.

## 6. Error codes

The `CurveError` enum starts at 7000. The client maps the names in `CURVE_ERRORS` to translated messages (`curves.errors.*`).

Main errors:
- `FeeTooHigh`, `InvalidCurveParams`, `MintNotFixed`;
- `NotTrading`, `TradingNotStarted`, `Slippage`;
- `MaxBuyExceeded`, `MaxSellExceeded`, `MaxWalletExceeded`;
- `ProtectionWalletLimit`, `OneBuyPerSlot`, `SellLocked`;
- `InsufficientReserves`, `NotGraduated`, `AlreadyMigrated`;
- `StillLocked`, `Unauthorized`, `CurveMath`.

## 7. Feature status

| Item | Status |
|---|---|
| Curve math, create, buy, sell, graduation | Implemented · Unit tested (Rust + TS cross-checks) · Devnet verified |
| Fee retention fix (f55db12) | Implemented · Unit tested · deployed to Devnet (hash match) and the full Devnet run passed on that build (`TEST_EVIDENCE.md` §2–3); the empty-wallet case itself is Rust-tested only |
| 25/50/75/100 % sell buttons, slippage, quotes, limit pre-checks (UI) | Implemented · e2e tested |
| Mainnet | Not deployed · Requires audit · Requires owner action |
