# Liquidity lock, token locks and vesting verification

Three different things are covered here. They are easy to confuse:

1. **LP lock of an OZRAN curve.** At migration, the LP is either burned or held by the curve PDA until a date. See `LIQUIDITY_MIGRATION.md`.
2. **OZRAN token locker.** Any SPL or Token-2022 token, including LP tokens, can be locked with a fixed linear or tranche schedule for one beneficiary.
3. **Verification.**
   - Declared allocations (project tokenomics) are compared with tokens actually held in OZRAN locks.
   - Liquidity is checked on chain.

## 1. Token locker (on chain)

**Source:** `programs/ozran-launchpad/src/locker.rs`.
**Instructions:** `create_lock` and `claim_lock`.

**Schedules:**
- *linear:* nothing before `cliff_ts`, then `total · (now − start) / (end − start)`, everything from `end_ts`. A plain time lock has start = cliff = end.
- *tranches:* up to 8 `(time, amount)` steps that sum to `total`.

**Fixed at creation:** the schedule, the beneficiary, the amount and the category. The categories are `liquidity`, `team`, `creator`, `investor`, `treasury` and `other`.

**There is no instruction to change, revoke or cancel a lock.** Only the beneficiary can claim, and only what has vested:
- `NotBeneficiary` refuses anyone else;
- `NothingToClaim` refuses a claim of nothing new.

**Limits:**
- maximum duration 10 years;
- tokens with a transfer fee are refused, because the vault must hold exactly `total`.

**UI** (`/app/launchpad/locks`):
- look up locks by mint or by the connected wallet;
- create a lock (with balance and schedule checks);
- the beneficiary can claim.

**API:** `GET /api/launchpad/locks?mint=|wallet=|address=`, rate-limited to 60 requests per minute per IP. A lookup by `address` re-reads the account from the chain.

## 2. Badges: only with on-chain proof

| Badge | Shown only when |
|---|---|
| LP **Burned** | at least 99 % of the pool's issued LP is burned (LP mint supply read on chain against the pool's issued LP) |
| LP **Locked (OZRAN)** | the OZRAN curve vault holds the LP **and** the unlock time is in the future |
| Lock **Verified** | the lock account exists under the OZRAN program and was decoded from the chain |
| Third-party locker, or LP in a wallet | shown as "held elsewhere — not verified", **never** as locked |

## 3. Vesting verification: declared vs on chain

**Code:** `compareVesting` in `src/lib/launchpad/vesting-check.ts` (unit tested).

1. Declared allocations come from the linked project's tokenomics. They are self-reported.
2. Each label is mapped to a category by multilingual keywords: team, investor, treasury, liquidity, creator or other.
3. For each category, the tool compares:
   - the declared percentage of supply;
   - the percentage still locked in non-expired OZRAN locks (`total − claimed`).
4. Each category gets a status:
   - `covered`: the locked share reaches the declared share;
   - `partial`: some is locked, but less than declared;
   - `none`: an allocation that is expected to be locked (team, investor) has no lock;
   - `notExpected`: the category does not normally need a lock.

**Where this appears:**
- the curve page shows this table;
- the Trust Score turns it into the `vestingLocks` factor (`TRUST_SCORE.md`).

**What it does not check:**
- locks on other lockers;
- multisig or contract escrow;
- whether the declared percentages are honest.

## 4. Feature status

| Item | Status |
|---|---|
| Linear and tranche locks, claim by the beneficiary only, no revocation | Implemented · Unit tested · **Devnet verified**: tranche lock created, a stranger's claim refused, first tranche released, early second claim refused |
| Curve LP lock and creator-only withdrawal after unlock | Implemented · Unit tested · Devnet verified (early and stranger withdrawals refused) |
| Badges only with on-chain proof | Implemented · e2e tested (curve A shows "Burned (verified on chain)") |
| Declared-vs-on-chain vesting comparison | Implemented · Unit tested |
| Third-party lockers | Shown as unverified on purpose · reading them: Not implemented |
| Mainnet | Not deployed · Requires audit |
