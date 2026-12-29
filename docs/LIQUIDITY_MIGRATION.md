# Graduation and liquidity migration (Raydium CPMM)

- **Status:**
  - Implemented and unit tested: the Rust program test migrates into a real CPMM program loaded in `solana-program-test`.
  - **Devnet verified:** two curves graduated and migrated into Raydium CPMM pools on Devnet, and swaps then worked in those pools. Signatures are in `TEST_EVIDENCE.md`.
  - **Not on Mainnet:** this is not Mainnet deployed or verified, and it requires an audit.

## 1. What `migrate` does (one transaction, about 600k compute units)

**Who can call it.** Anyone, once the curve is `Graduated`. The caller pays only the transaction fee.

**Steps:**
1. **Work out the pool.**
   - Pool SOL = `graduation_sol − migration_reserve`.
   - Pool tokens = the tokens that make the pool open at the curve's final price (`poolTokens(vs, vt, realSol, reserve)`).
2. **Burn what the pool does not need.** This covers unsold curve tokens and the excess migration tokens.
3. **Create the pool.** Wrap SOL to WSOL, then call Raydium CPMM `initialize` with the curve PDA as the pool creator. Pool creation is paid from the migration reserve.
4. **Handle the LP tokens.**
   - *burn mode:* burned in the same instruction. The liquidity can never be withdrawn.
   - *lock mode:* held in a token account owned by the curve PDA until `lp_unlock_ts`. After that, only the curve's `creator` can call `withdraw_lp`. A call before then fails with `StillLocked`; a call by anyone else fails with `Unauthorized`.
5. **Close the temporary accounts.** The rest of the reserve goes to the creator.
6. **Emit `CurveMigrated`.** It carries the pool, LP mint, LP amount, LP burned or unlock time, pool SOL and tokens, burned tokens and reserve returned.

**CPMM program IDs and config:**
- Devnet: `DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb`
- Mainnet: `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C`
- The AMM config is fixed at curve creation and checked at migration.

## 2. Automatic migration (cranker) and retries

**Code:** `src/lib/server/curve-migrator.ts`, run by the 5-minute Worker cron (`/api/cron/curves`).

**The crank key (`CURVE_CRANK_KEY`).**
- Optional. It only pays transaction fees and never holds user funds.
- Without it, nothing is migrated automatically. Anyone, including the creator or any visitor, can press "Complete migration" on the curve page and sign with their own wallet.
- On Mainnet the cranker runs only when the launchpad Mainnet gate is on.

**Every attempt:**
- is simulated before it is sent;
- is recorded in `CurveMigration` with its trigger (`cron`, `user`, `admin` or `chain`), its status and its error;
- is shown on the curve page as public history.

**Backoff after a failure:** 1, 2, 4, 8, 16, 32 minutes, capped at 60. After `MAX_AUTO_MIGRATION_ATTEMPTS = 6` failures:
- the phase becomes `MANUAL_INTERVENTION`;
- an ops alert is raised;
- automatic attempts stop.

A person, or any user, can still run `migrate`. The instruction itself has no admin path.

**Observed migrations.** If someone else migrates a curve, the indexer sees `CurveMigrated` and records an `observed` row. A curve found only after it migrated still gets its trade history, because the cron also syncs `MIGRATED` curves that have no `lastSignature`.

**Phases shown to users:**

| Phase | Meaning |
|---|---|
| Active | Trading on the curve. |
| Threshold reached | The threshold is reached; migration has not started. |
| Migration pending | A migration attempt is in progress. |
| Migrated | The pool is live. |
| Migration failed (will retry) | The last attempt failed; another is scheduled. |
| Manual intervention needed | Automatic attempts are used up. |

## 3. What the page proves

The "Liquidity" card (`GET /api/launchpad/liquidity?mint=…`) reads the chain:
- every Raydium CPMM SOL pool for the mint;
- its reserves;
- the LP supply issued versus burned;
- the LP held by the OZRAN curve vault and its unlock time;
- OZRAN locker "liquidity" locks.

Rules:
- The **Burned** badge appears only when at least 99 % of the LP is burned on chain.
- The **Locked** badge appears only when the OZRAN vault holds LP and the unlock time is in the future.
- LP held anywhere else (another locker, a wallet) is reported as "elsewhere / not verified", never as locked.

## 4. Adding Meteora (or another venue) later

The migration target is isolated:
- on chain, in `migrate` (CPMM accounts and the `initialize` CPI);
- off chain, in `src/lib/solana/cpmm.ts` (addresses, pool decoding, LP status).

Adding a venue means:
1. adding a `venue` field to `CreateCurveArgs` (a new account version);
2. adding a second CPI branch in `migrate`;
3. adding a `venue` module next to `cpmm.ts`;
4. extending `liquidityReport`.

The phase machine, cranker, history and UI do not depend on the venue. Nothing is implemented for Meteora yet: **Not implemented**.

## 5. Feature status

| Item | Status |
|---|---|
| Graduation at threshold | Implemented · Unit tested · Devnet verified |
| CPMM migration, LP burn | Implemented · Unit tested · Devnet verified (curve A) |
| CPMM migration, LP lock + creator-only withdrawal after unlock | Implemented · Unit tested · Devnet verified: lock held, early and stranger withdrawals refused (curve B) |
| Automatic cranker, backoff, manual-intervention state, public history | Implemented · Unit tested (phase logic) · Integration tested (`tests/integration/curve-indexer.db.test.ts`: waits without a key, backs off, MANUAL_INTERVENTION + ops alert after 6 attempts, a failing simulation is never sent) · Devnet: cron ran locally and recorded the curves. Automatic migration by the cranker on the live site requires owner action: `CURVE_CRANK_KEY` is not set. |
| Meteora | Not implemented (design above) |
| Mainnet | Not deployed · Requires audit · Requires owner action |
