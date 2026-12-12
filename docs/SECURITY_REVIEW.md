# Launchpad expansion — internal security review

**This is an internal review by the team that wrote the code. It is not an independent audit.** It does not replace one. An independent audit of `programs/ozran-launchpad` is a precondition for Mainnet (see `MAINNET_READINESS_REPORT.md`).

| | |
|---|---|
| Scope | the bonding-curve, migration, LP-lock and token-lock instructions of `programs/ozran-launchpad` (`curve.rs`, `curve_math.rs`, `locker.rs`); the off-chain indexer, migration cranker and launchpad APIs; the Trust Score OZRAN factors |
| Out of scope | the older sale instructions (reviewed in `FINAL_AUDIT_2026-12.md`); Raydium CPMM itself (third-party program); the trading vault |
| Code reviewed | the `claude/ozran-build` branch up to `0b88686` |
| Program on Devnet | `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3`, build hash `583411939dbd6d7146a1a4520ce0f830802c69406362494f49268ccfe189dc13`. The workflow compared the deployed program with this build and they match (run [48988345609](https://github.com/shahrozrzm/OZRAN/actions/runs/48988345609), 2026-12-12). |

## 1. Program — checks that hold

Each item below is enforced in the program and covered by a Rust test (`programs/ozran-launchpad/tests/curve.rs`, `curve_props.rs`) unless noted.

### Custody and authority
- **No admin key over curve funds.** There is no instruction that lets OZRAN, an admin or the platform treasury move:
  - SOL or tokens out of a curve;
  - LP out of a lock;
  - tokens out of a token lock.

  Only these flows exist:
  - **Trading.** Traders buy and sell against the curve.
  - **`migrate`.** It is permissionless. The pool, burn and creator remainder are fixed by the curve's own parameters.
  - **`withdraw_lp`.** Only the creator can call it, and only after `lp_unlock_ts` (`StillLocked`, `Unauthorized` tested).
  - **`claim_lock`.** Only the beneficiary can claim, and only vested amounts (`NotBeneficiary`, `NothingToClaim` tested).
- **The mint must be fixed.** `create_curve` requires no mint authority and no freeze authority (`MintNotFixed`). The creator can neither mint more nor freeze buyers.
- **Fees are capped.** The platform fee and the creator fee are each at most 100 bps (`FeeTooHigh`). Fees are fixed at creation and cannot be changed later.

### Curve maths and parameters
- **The curve is solvent.** The SOL vault must keep the rent minimum plus `real_sol` after every sell (`InsufficientReserves`). Property tests check:
  - buy/sell round trips never profit;
  - reserves never go below what is owed.
- **Parameters are validated.**
  - the curve supply is less than the virtual tokens;
  - the migration reserve is at least 0.2 SOL;
  - the graduation SOL is at least the reserve plus 0.1 SOL;
  - the migration tokens cover the pool at the graduation price;
  - start ≤ 30 days ahead;
  - protection ≤ 24 h;
  - LP lock between 1 day and 10 years;
  - at most 8 tranches, summing exactly to the total.

### Migration
- **Migration is pinned to the real pool.** The following must equal the addresses derived from the curve's own fixed CPMM program and AMM config:
  - pool;
  - LP mint;
  - authority;
  - both vaults;
  - observation account;
  - the curve's token, WSOL and LP accounts.

  The CPMM program must be one of Raydium's two official IDs. A caller therefore cannot redirect migration funds to a pool of their choosing.
- **Unsold and excess tokens are burned at migration.** This is not a transfer, so no one receives the leftover supply. Tested: sold + pool + burned = deposit.

### Token-2022
- **Token-2022 transfer fees are refused by the locker.** The vault must receive exactly `total` (`TransferFeeNotSupported`), so a lock can never promise more than it holds.

### Launch protection
- **Launch protection is enforced in the program, not the UI.** The program enforces:
  - start time;
  - max buy;
  - max wallet;
  - max sell;
  - the per-wallet protection budget;
  - one buy per slot per wallet;
  - no-sell during the window.

  Each limit has its own error and test. The UI never claims this stops all bots or MEV (`ANTI_SNIPER_AND_LAUNCH_PROTECTION.md`).

## 2. Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| LP-1 | Medium | **A fee recipient with zero lamports could halt trading.** A system account cannot receive less than the rent-exempt minimum while empty. So a creator who emptied their wallet (or a fresh treasury) made every small buy and sell fail with a rent error. | **Fixed** in `f55db12`. Buys route an undeliverable fee to the curve's SOL vault, and sells leave it there. That SOL reaches the creator with the reserve remainder at migration. Test: `an_emptied_creator_wallet_cannot_block_trading`. **Deployed to Devnet** (hash above). The full Devnet run passed on this build (run [48989336235](https://github.com/shahrozrzm/OZRAN/actions/runs/48989336235), `TEST_EVIDENCE.md` §3). The empty-wallet case itself is covered by the Rust test, not by a Devnet transaction. |
| LP-2 | Low | **The platform treasury is chosen by whoever creates the curve.** The program stores whatever `platform_treasury` the creator passes (fixed afterwards). A creator using their own client can send the platform fee to themselves. The source comment on that account says "the app lists only curves that name OZRAN's treasury". **That is not accurate**: discovery lists every curve of the program. | **Decided 2026-12-12 (owner delegated the choice): (b) + (c).** Curves with another treasury are no longer ranked, listed or sponsored (`isListable` in `src/lib/server/curve-views.ts`); their own page stays open with the warning badge and a translated note saying why. The program comment "the app lists only curves that name OZRAN's treasury" is now accurate. Test: `tests/integration/curve-listing.db.test.ts`. Option (a) is recommended for the program version that goes to the independent audit, before Mainnet. |
| LP-3 | Low | **With an unfunded platform treasury, the platform's fees go to the creator.** Because of the LP-1 fix, fees for a treasury below the rent minimum end in the curve vault and so with the creator at migration. | By design. The OZRAN treasury must hold the rent minimum. The Devnet evidence workflow pre-funds it. Recorded in `OPERATIONS_AND_RECOVERY.md`. |
| LP-4 | Info | **Migration depends on a third-party program.** Raydium CPMM pools and fee tiers belong to Raydium. Their upgrade authority is outside OZRAN's control. | Documented. The `migrate` CPI was exercised end-to-end on Devnet (pool created, swap in the new pool). Meteora is not implemented (the module is designed so it could be added). |
| LP-5 | Info | **The single cranker key is low value.** `CURVE_CRANK_KEY` only pays transaction fees for the permissionless `migrate` instruction. It cannot move curve funds. If it leaks, the attacker can only spend its few lamports. | Optional; not configured on production. Anyone can migrate from the curve page with their own wallet. |
| LP-6 | Info | **The Devnet upgrade authority is a single key.** The Devnet deployer (`ddH2…pmSK`) can upgrade the program. | Devnet only. For Mainnet, the upgrade authority must move to the Squads 2-of-3 multisig (rehearsed on Devnet, `SQUADS_OWNER_REHEARSAL.md`). **Requires owner action.** |

## 3. Off-chain review

- **The chain is the source of truth.**
  - Every state change comes from decoded program events of confirmed transactions (`ingestSignature`). This covers trades, migration and locks.
  - A user-reported signature that is not a real event of this program changes nothing. Tested against a real database in `tests/integration/curve-indexer.db.test.ts` (failed transactions, events forged by another program, idempotent trades, user-reported migrations), and the log parser in `tests/unit/curve-client.test.ts`.
- **No badge without proof.**
  - The "LP burned" and "LP locked" states are read from the pool and curve accounts.
  - Locks from other lockers show as **unverified**.
  - Vesting is only "covered" when an OZRAN lock of the right size exists.
  - Admin approval shows the `notAudit` disclaimer everywhere.
- **Admin powers.** Admins can approve, reject, suspend or reinstate projects (each logged with a reason, public history) and hide curves from discovery (a database flag; there is no admin screen for it yet). **None of these touch funds.**
- **Abuse limits.** All public launchpad APIs have per-IP rate limits and caches (`LAUNCH_ANALYTICS.md` §3). The cron route needs a key derived from `SESSION_SECRET` and compared in constant time.
- **Secrets.**
  - The crank key is read from the environment, never logged or returned.
  - The CI deployer key is written to a temporary file, and a "Remove keys" step deletes it.
  - No private keys are in the repository.

## 4. What this review did not do

- No formal verification. No fuzzing beyond the property tests.
- No review of Raydium CPMM.
- No economic attack modelling beyond the simulator scenarios: sandwiching of curve trades is possible like on any AMM, and slippage limits are the user's protection.
- No penetration test of the hosting.
