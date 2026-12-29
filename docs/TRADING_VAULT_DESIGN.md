# Trading vault: automated copy trading with limited permissions

> **Status: design for approval (Phase 4).** Nothing here is built. Phase 5 (building it) starts only after the owner
> approves this document, and any mainnet use waits for an independent audit and a legal review.

## 1. Goal and non-goals

**Goal.** Let a user turn on copy trading that executes without a wallet prompt for every trade, while:

- OZRAN never receives, stores or derives the user's private key or seed phrase;
- the key that executes trades can only **swap inside the user's own vault**, within limits the user set on-chain;
- the user can **withdraw everything at any time**, and **pause or revoke** automation in one transaction;
- the same signal can never execute twice, and a prepared order can never be replayed.

**Non-goals.**

- No pooled funds. Each user has their own vault; there is no shared balance and nothing OZRAN can count as revenue.
- No leverage, borrowing, perps or transfers to third parties.
- No promise of profit, and no claim that a token is safe. Copying a trade copies its risk.

## 2. Why the current pieces are not enough

The bot today (`src/lib/copy-trade/bot.ts`, `src/lib/client/copy-exec.ts`) prepares each copy and the user signs it.
Since Phase 0 the transaction is checked against what was shown before the user signs. To remove the per-trade
signature, some key other than the user's must be able to act. These are the existing ways to do that, and why each fails:

| Option | Why it does not work |
|---|---|
| SPL `approve` (delegate) to an OZRAN key | A delegate can **transfer** the approved amount to any account, not only swap. A leaked key drains the allowance. |
| Squads v4 member with execute rights | With threshold 1 that member has **full control** of the vault, including transfers out. |
| Squads spending limits | Allow transfers to **fixed destinations**. A swap needs arbitrary DEX accounts, so this cannot express "swap only". |
| Session keys in the browser | They only work while the page is open, and the key sits in the browser. They do not give unattended execution. |
| Custodial account | Ruled out by the project's security rules. |

So an **on-chain policy layer** is needed. It must be able to say "this key may swap from mint A to mint B, at most
X per trade and Y per day, and the output must come back to the vault".

## 3. Options

### A. Custom Anchor program: `ozran-trading-vault` (recommended)

A small program owns one vault per user and exposes a single `execute_swap` that calls the Jupiter v6 program by CPI.
It checks the policy before the call and the balances after it.

- **Pros.** Every rule is ours and testable: base mints, caps, replay protection, output destination, emergency stop.
  It follows the same patterns as the launchpad program (PDAs, LiteSVM and program-test, devnet workflow).
- **Cons.** New code with custody of user funds, so it needs its own audit. We also depend on Jupiter's program
  interface, and a Jupiter upgrade could break execution (never fund safety: the post-checks still run).

### B. An existing policy or smart-wallet program (for example Swig)

Programmable wallets with role-based permissions exist on Solana. **I have not verified** for any of them:

- whether they can enforce "output must return to this wallet" for an arbitrary Jupiter route;
- whether they can enforce per-trade and daily caps measured in SOL;
- their audit status for the exact version deployed.

If one does all three, it could replace the program in option A and remove most of the audit cost.

**Recommendation (done; see the evaluation below).** Spend 1–2 days evaluating option B first, against the checklist in section 9. If nothing passes,
build option A. The rest of this document describes option A. An option B integration would need to meet the same
threat model.

### C. Keep manual signing

This is what exists today. It is the safest option, and it stays the default even if A or B ships.

### Option B evaluation: Swig (done 2026-12-09)

Sources:
- the program source at `anagrambuild/swig-wallet`, commit `c641278` (2026-11-05), read rather than taken from
  marketing pages: `program/src/actions/sign_v2.rs` and `state/src/action/*`;
- the two audit reports in that repository;
- the program account on mainnet and on devnet.

| Check | Result |
|---|---|
| Program live | `swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB`, executable on mainnet and devnet. |
| Audits | Accretion (July 2025; findings included critical issues, remediation commits listed). Halborn assessment, Aug 4–31 2026, assessed commit `1735f549…` plus later commits; only an executive summary is public. The repository head is newer than both. Whether the deployed binary matches an audited commit is **not verified** (would need `solana-verify`). |
| Upgrade authority | Upgradeable. Authority `8o2ZThbZ5Bky4RcPVBYjyWuzVtqfwfqPMbsboTkFf3aQ` is a system account; whether it is a multisig is not verified. Whoever holds it could change the rules for every Swig wallet. |
| Role restricted to programs | Yes: a role can be limited to listed programs (`Program`), a curated set (System, Token, Token-2022, Stake), or all. |
| Per-trade and daily caps in SOL | Yes: `SolLimit` / `SolRecurringLimit` and per-mint `TokenLimit` / `TokenRecurringLimit`. They are measured as **balance debits** of every wallet-owned account across the whole instruction, including CPIs. |
| Output must return to the wallet | **No.** Limits count only what leaves the wallet; nothing checks that a swap's output comes back. A leaked executor key can send swap output to itself, up to the cap per window, without even needing a rigged pool. |
| Fence on other wallet accounts | Partly. Every wallet-owned account is snapshotted and hashed, and any debit must be covered by a limit for that mint, otherwise `PermissionDeniedMissingPermission`. |
| **Automated sells** | **Not possible for arbitrary tokens.** Spending a mint that has no limit configured is refused. A copied buy of a new token could therefore only be sold automatically if the owner had added a limit for that exact mint beforehand, which needs the owner's signature. |
| Session expiry / revoke | Yes (session variants, on-chain revoke). |
| Stop-only admin for OZRAN | Not applicable. OZRAN would hold only the executor role; it has no emergency stop across users except revoking its own key's use (users must remove the role). |

**Conclusion.**

- Swig can run **automated buys** today with an audited, live program, and with no new on-chain code from us. The
  worst-case loss is the same as in option A: the cap per window.
- It cannot automate **sells** of tokens the bot just bought. It also does not force swap output back into the wallet,
  so a leaked key can take the capped amount more easily than in option A.
- It adds a dependency on a third party's upgrade key.

**Recommendation** (needs the owner's decision, section 12):

- **5a.** Ship automated buys on Swig: one executor role per user with `Program(Jupiter)` and a `SolRecurringLimit`,
  plus an expiry. Sells stay one-click (prepared by the bot, signed by the user), exactly as today. This is the fastest
  and cheapest path: the work is the executor service and the UI, and the review covers our executor only.
- **5b.** Build option A only if fully automated sells are required, or if relying on Swig's upgrade authority is not
  acceptable.

## 4. Option A in detail

### 4.1 Accounts

```
Config (one per deployment, PDA ["config"])
  admin: Pubkey            // Squads multisig. Can only add executors to `revoked` and set `paused_all`.
  paused_all: bool         // stops execute_swap for every vault; never blocks withdraw
  revoked: [Pubkey; 8]     // executor keys refused everywhere (leak response)
  jupiter_program: Pubkey  // fixed at init: JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4
  base_mints: [Pubkey; 2]  // WSOL, USDC

Vault (one per user and id, PDA ["vault", owner, id])
  owner: Pubkey
  executor: Pubkey         // the key the user authorised; Pubkey::default() = automation off
  paused: bool
  policy: Policy
  day_start: i64, spent_today: u64     // in base-mint units, per base mint
  executions: u64
  bump

Policy (inside Vault, set only by the owner)
  max_trade: [u64; 2]          // per base mint (lamports, USDC base units)
  daily_cap: [u64; 2]
  expires_at: i64              // automation stops by itself; maximum 30 days ahead
  allow_sells: bool
  mint_rules: u8               // bit flags: no freeze authority, no mint authority, no Token-2022 dangerous extensions
  allowlist: [Pubkey; 16]      // optional; empty = any mint that passes mint_rules
  max_fee_bps: u16             // disclosed platform fee ceiling, 0 = none

Execution receipt (PDA ["exec", vault, signal_id[0..32], signal_id[32..64]])
  created_ts: i64          // its existence is the replay guard
```

Token balances sit in **associated token accounts owned by the vault PDA**, created when the user deposits or by the
executor before a buy. The vault PDA holds no free SOL: it is program-owned, so nobody can debit its lamports except
the program. SOL is kept as WSOL.

### 4.2 Instructions

| Instruction | Signer | Effect |
|---|---|---|
| `create_vault(id)` | owner | Creates an empty vault with automation off. |
| `deposit` | owner | Plain SPL transfer into a vault ATA (WSOL wrap for SOL). No program logic is needed; the UI builds it. |
| `withdraw(mint, amount)` | owner | Vault ATA → **the owner's ATA**. Works while paused, while `paused_all` is set, and after revocation. Never blocked. |
| `set_policy(policy)` | owner | Replaces the policy. Rejects `expires_at` more than 30 days ahead, zero caps, and `max_fee_bps` above 100. |
| `set_executor(key)` | owner | Authorises a key. `Pubkey::default()` revokes it immediately. |
| `pause / resume` | owner | Stops or restarts `execute_swap` for this vault. |
| `execute_swap(args)` | executor | The only path that moves funds without the owner. See 4.3. |
| `close_receipt` | anyone | Closes receipts older than 2 days and returns their rent to the payer. Safe because of the freshness window in 4.3. |
| `admin_revoke(key)`, `admin_pause_all(bool)` | Config.admin | Stop-only powers. There is no admin instruction that moves funds. |
| `close_vault` | owner | Requires every vault ATA to be empty; closes the ATAs and the vault, and returns the rent to the owner. |

### 4.3 `execute_swap` checks

`args = { input_mint, output_mint, amount_in, min_out, signal_id: [u8; 64], signal_ts: i64, route_data: Vec<u8> }`

**Before the CPI:**

1. The signer equals `vault.executor`, is not default, and is not in `Config.revoked`.
2. `!vault.paused`, `!Config.paused_all`, and `now < policy.expires_at`.
3. **Freshness:** `|now − signal_ts| ≤ 120 s`. The honest executor sets `signal_ts` to the leader transaction's block time, so an old signal
   is refused even after its receipt is closed. Against a compromised executor, freshness and receipts do not help
   (it can invent signal ids); the caps do.
4. **Replay:** the execution receipt is created with `init`. If it already exists the transaction fails, so one signal
   executes at most once per vault.
5. **Direction:** a buy is base mint → token. A sell is token → base mint, and only if `allow_sells`.
   Token → token and base → base are refused.
6. **Caps on buys:**
   - `amount_in ≤ max_trade[base]`;
   - reset the day window when `now ≥ day_start + 86400`;
   - `spent_today + amount_in ≤ daily_cap[base]`.
7. **Mint rules.** The program reads the token's mint account and refuses it on:
   - freeze authority set, if that rule is on;
   - mint authority set, if that rule is on;
   - Token-2022 `PermanentDelegate`, `TransferHook`, `NonTransferable` or `DefaultAccountState(Frozen)`, always;
   - not being on a non-empty allowlist.
8. **Account fence.** Every account passed to the CPI is examined. Any token account whose owner is the vault PDA must
   be exactly the input ATA or the output ATA. No other vault-owned account may be handed to Jupiter. The CPI target
   must be `Config.jupiter_program`.
9. Snapshot the input and output balances, delegates and close authorities.

**CPI:** `invoke_signed` into Jupiter with `route_data`, with the vault PDA as the user authority.

**After the CPI:**

10. The input decreased by **at most** `amount_in`.
11. The output increased by **at least** `min_out`.
12. Both ATAs still have owner = vault, no delegate and no close authority. A malicious route cannot leave an approval behind.
13. On a buy, add `amount_in` to `spent_today`. Increment `executions` and emit `Executed { vault, signal_id, in, out }`.

Any failed check reverts the whole transaction, CPI included.

### 4.4 Who chooses `min_out`

The executor computes `min_out` from a live Jupiter quote and the user's slippage setting. **The program cannot verify a
quote.** A compromised executor could therefore route a buy through a pool it controls, at a bad price. On-chain defences:

- the caps bound the loss per trade and per day;
- the mint rules and allowlist limit which tokens it can buy;
- for SOL↔USDC legs a Pyth price check is possible, but buys and sells always have one side in a token without an oracle.

This is the main residual risk. It is stated plainly in the UI and in the threat model. It is also why the default
caps must be small.

## 5. Executor service

- A separate worker, not the web app. It holds an **executor hot key** in a secrets store (a Cloudflare Worker secret or
  a cloud KMS), never in the repository and never in the browser.
- **Input:** leader swaps from a Helius webhook, or polling of followed wallets. It reuses the existing signal parser and
  bot rules (`parse.ts`, `bot.ts`) so paper, manual and automated modes decide the same way.
- **Per signal and vault:** quote → build Jupiter swap instructions with the vault PDA as user (`wrapAndUnwrapSol: false`,
  ATAs pre-created) → wrap them in `execute_swap` → simulate → send. The fee payer is the executor key, so users pay no
  SOL fees for automated trades. That cost has to be covered by a disclosed fee or by OZRAN.
- **Limits:**
  - per-vault rate limit;
  - global spend alarm;
  - automatic `admin_pause_all` if the failure rate or spend spikes;
  - a structured log of every attempt with its signature. No key material and no full wallet data is logged.
- **Key rotation:** a new executor key needs each user to sign `set_executor` once, which is shown in the UI. OZRAN
  cannot swap a user's executor by itself, because that power would equal a compromised executor. The admin can only
  revoke a leaked key everywhere, at once.

## 6. Threat model

| Threat | Result | Defence |
|---|---|---|
| Executor key leaked | Attacker trades within caps until revoked. **Cannot withdraw or transfer.** | Account fence, post-checks, caps, expiry, `admin_revoke`, owner `set_executor(default)` |
| Executor routes through its own pool (bad price) | Loss up to `max_trade` per trade and `daily_cap` per day, plus bad-price sells of open positions | Small default caps, mint rules, allowlist, monitoring, residual risk disclosed |
| Duplicate or replayed signal | Refused | Receipt PDA keyed by the 64-byte signal id; 120 s freshness; receipts only closable after 2 days |
| Malicious `route_data` asks Jupiter to send output elsewhere | Output increase < `min_out` → revert | Post-check 11 |
| Route touches another vault account (for example a large USDC balance) | Refused before the CPI | Account fence (check 8) |
| Route leaves a delegate or close authority on the vault ATA | Revert | Post-check 12 |
| Token-2022 permanent delegate or transfer hook drains the vault | Refused | Mint rules (check 7) |
| OZRAN admin key compromised | Can pause everything or revoke executors. **Cannot move funds.** | Stop-only admin, Squads multisig as admin |
| Program upgrade authority compromised | Could replace the program and drain vaults | Upgrade authority on a Squads multisig with a time lock, or an immutable program after the audit (same as launchpad L1) |
| Jupiter program upgraded or broken | Swaps fail; funds stay | Post-checks are independent of Jupiter; owner withdraw always works |
| User phished into signing `set_policy` with huge caps | Larger exposure to the risks above | The UI shows caps in SOL and USD and has a hard ceiling; `expires_at` is at most 30 days |
| Front-running or sandwich of executor transactions | Worse price | Slippage setting, Jito bundles or priority fees as an option; a market risk, not a custody risk |

## 7. Value at risk, stated honestly

Assume the executor is fully compromised. What a user can lose before they or OZRAN react is about:

`min(vault balance, daily_cap) per day + whatever the open token positions can be sold for badly`

**The user can never lose more than they deposited into the vault**, and nothing outside the vault is reachable.
Suggested defaults: `max_trade` 0.1 SOL, `daily_cap` 0.5 SOL, expiry 7 days, sells on, freeze and mint authority rules on.

## 8. UI (Phase 5)

1. Create the vault.
2. Deposit SOL (shown as SOL, held as WSOL).
3. Policy form with plain-language caps.
4. "Turn on automation". This is one signature that shows the executor key, the caps and the expiry.

Afterwards the vault page shows:

- an activity list from the program's events, with explorer links;
- buttons for pause, revoke and **Withdraw all**;
- a banner that explains the residual risk from section 4.4.

Manual mode stays the default.

## 9. Test plan (Phase 5)

- **Unit (Rust):** policy validation, day window rollover, cap arithmetic and overflow, mint-rule parsing (including
  Token-2022 extensions).
- **Program tests (solana-program-test or LiteSVM, with a mock "Jupiter" program):**
  - success for a buy and a sell;
  - every refusal in 4.3 with its exact error code;
  - a route sending output elsewhere;
  - a route touching a third vault ATA;
  - a route that approves a delegate;
  - replay of the same signal;
  - a stale signal;
  - a revoked executor;
  - `paused_all`;
  - withdraw while paused or revoked;
  - `close_vault` with a balance left.
- **Integration against real Jupiter** on a mainnet fork (LiteSVM with cloned accounts) for one real route, because
  devnet has no meaningful Jupiter liquidity.
- **Property tests:** random cap and trade sequences never exceed `daily_cap` within any 24 h window.
- **Executor service:** unit tests on decisions (shared with `bot.ts`) and a dry-run mode that simulates without sending.
- **Option B checklist** (if evaluated first):
  - enforces the output destination;
  - per-trade and daily caps in SOL;
  - fence on other wallet accounts;
  - stop-only admin;
  - audit report for the deployed version;
  - upgrade authority controls.

## 10. Rollout

1. Devnet with a mock Jupiter, then a mainnet fork.
2. Independent audit of the program and a review of the executor.
3. Legal review. Automated trading on a user's behalf may count as portfolio management or investment advice in some
   jurisdictions.
4. Mainnet behind a flag, with low caps and only selected mints, for invited users.
5. Raise the limits only with monitoring data.

## 11. Effort and cost (estimates, not quotes)

| Item | Time | External |
|---|---|---|
| Option B evaluation | 1–2 days | — |
| Program + tests (option A) | 2–3 weeks | — |
| Executor service + monitoring | 1 week | hosting ~5–50 USD/month; RPC/webhook plan |
| UI | 3–5 days | — |
| Audit | 2–6 weeks calendar | ~15,000–40,000 USD (market range) |
| Legal review | — | depends on jurisdiction |

## 5a. Implementation (built 2026-12-09; devnet/test only, mainnet refused in code)

The owner approved 5a ("موافق پیشنهادها"). What exists now:

| Piece | File |
|---|---|
| Role builders, on-chain role check, deterministic wallet id, owner withdraw of SOL and tokens | `src/lib/swig/automation.ts` |
| Server switches (`COPY_AUTOMATION_NETWORKS`, `SWIG_EXECUTOR_KEY`); `MAINNET_AUTOMATION_ALLOWED = false` | `src/lib/swig/config.ts` |
| Pure rules: sizing, instruction allowlist, simulation check | `src/lib/swig/plan.ts` |
| Executor (scheduled every minute from `worker.ts` via `/api/cron/copy-automation`) | `src/lib/swig/executor.ts` |
| Enable (after reading roles back from chain) / status / stop | `src/app/api/copy-trade/automation/route.ts` |
| Data: `CopyAutomation`, `CopyExecution` (unique automation+signal = replay guard) | `prisma/schema.prisma` |
| UI card on the copy-trade page | `src/components/trade/copy-automation.tsx` |

**Executor role, as granted** (`executorActions`): `ProgramCurated` (System, SPL Token, Token-2022, Stake);
`Program` for the network's swap program (Jupiter on mainnet, Raydium CPMM on devnet, where Jupiter has no
liquidity) and the associated-token program; `SolRecurringLimit(cap, window)`; `TokenRecurringLimit(WSOL, cap, window)`.
The server enables a wallet only if its executor role is exactly this set (`checkAutomationRoles`), the owner is root,
and the cap is within the app's ceiling (5 SOL).

**Found by testing on the real Swig binary (LiteSVM), and handled:**
- A buy wraps SOL and the swap then spends WSOL, which Swig counts as a token debit. Without a WSOL limit the swap is
  refused (0xbbe). Hence the WSOL limit, equal to the SOL cap.
- Swig refuses `SetAuthority`, `Approve` and `CloseAccount` on wallet token accounts for this role, even closing back to
  the wallet itself. The executor therefore strips the WSOL unwrap step; the empty WSOL account stays and is reused.
- The SDK's `canUseProgram()` reports `true` for any program under `ProgramCurated`, and `solSpend()` can return a
  program action's control; the role check reads each action itself instead.

**Server-side checks before the executor signs** (on top of the chain's limits): the signal is a buy, after the
automation was enabled, at most 3 minutes old, claimed once in the database; token is classic SPL with no mint or
freeze authority; price impact within the user's limit; every inner instruction is either the single swap (delivering
into the wallet's own token account), creating the wallet's own token account, moving SOL into the wallet's own WSOL
account, or SyncNative; the simulated result gives the wallet at least the quoted minimum and spends no more than the
buy plus 0.005 SOL rent. Sends are settled on the next run (confirmed, failed, or expired).

**Tests:** `tests/integration/swig-automation.svm.test.ts` (8, real Swig), `tests/integration/swig-cpmm.svm.test.ts`
(a real CPMM pool: two buys within a 0.3 SOL cap, the third refused by Swig, owner withdraws the tokens),
`tests/unit/swig-plan.test.ts` (sizing, instruction allowlist attacks, simulation check, switches),
`tests/e2e/copy-automation.spec.ts` (API off by default, card shown).

**Not yet shown on a live cluster.** No devnet transaction has been sent by the executor: the devnet test wallet has
no SOL (the RPC faucet is closed; faucet.solana.com needs a person). Mainnet is not allowed by the code at all.

**Limitations:**
- Latency: while an automation is on, the scheduled job runs every minute (up to 120 hours a month for the whole site, then every 30 minutes; see `DATABASE_SLEEP.md`), so a copied buy can lag the leader by one to two minutes.
- Automated sells are not possible (Swig limits; see the evaluation). Sells: move tokens to your wallet, sell there. Automated sells are built separately in Phase 5b (OZRAN's own trading vault, devnet): see `AUTO_SELL_PLAN.md`.
- A leaked executor key can spend up to each user's cap per window into a route of its choosing (no output check
  on-chain). The server checks do not help against a stolen key; the cap and revocation do.
- Swig's own upgrade authority remains a third-party trust assumption.
- Expiry is enforced by the server, not by the chain: the user picks 1, 7 (default) or 30 days, after which the
  executor stops and the user turns it on again. The on-chain role itself stays until the user revokes it, so a stolen
  executor key could still use it after the server-side expiry; revoking is the on-chain stop.
- The executor pays network fees from its own SOL; below 0.005 SOL it stops without using up any signal.
- Fees: the executor pays network fees from its own SOL (decision 3 below, defaulted to "OZRAN pays" for the test
  phase; no fee is charged on automated trades).

## 12. Decisions needed

1. Approved 2026-12-09: per-user vault, a swap-only executor, owner-only withdraw, stop-only admin.
2. Option B evaluated (see above). Approved 2026-12-09: **5a** (Swig, automated buys, manual sells), devnet/test first.
3. Who pays the executor's network fees: a disclosed fee per automated trade (up to `max_fee_bps`), or OZRAN?
   (Built as "OZRAN pays" for now; revisit before mainnet.)
4. Default caps (suggested: 0.1 SOL per trade, 0.5 SOL per day, 7-day expiry).
5. Mainnet only after audit and legal review (this is the plan unless you decide otherwise).
