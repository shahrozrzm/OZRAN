# Automated sells: plan (Phase 5b)

> **Status: approved 2026-12-09 ("موافق"), devnet only; building stage by stage (log in §10).** It is a major
> architectural change (a new on-chain program that holds user funds). Mainnet stays refused in code
> until an independent audit and a legal review are done.

## 1. Why the current automation cannot sell

Phase 5a (automated buys) uses a Swig wallet. The executor's role has a SOL limit and a WSOL limit, and the
server checks every instruction before signing. To sell a token, the executor must spend that token, and Swig only
lets a role spend a token if the role carries a **token limit for that exact mint**. The mint is only known when the
leader buys, so the owner would have to sign a new role for every token. That defeats automation.
The alternative, a role with `All` or an open token permission, lets a stolen executor key **transfer** tokens
out. It is ruled out by the security rules.

Swig also cannot check the result of a swap on-chain (no "output must come back to this wallet"). For buys, the SOL
cap bounds the damage. For sells there is no such bound: a bad-price sell can lose a whole position.

So automated sells need the custom program from `TRADING_VAULT_DESIGN.md` §4 (option A): **`ozran-trading-vault`**.

## 2. What gets built

One Anchor program (same toolchain as `programs/ozran-launchpad`, anchor-lang 0.32.1). It holds one vault per user
and does both buys and sells. Each swap is a CPI the program checks before and after the call.

| | 5a (today) | 5b (this plan) |
|---|---|---|
| Custody | User's Swig wallet | User's vault PDA (program-owned) |
| Buys | Yes, SOL cap enforced by Swig | Yes, caps enforced by our program |
| Sells | Manual only | **Automatic**, mirroring the leader's sold share |
| Output checked on-chain | No | **Yes**, the output must arrive in the vault, at least `min_out` |
| Withdraw | Owner only | Owner only, never blocked |
| Third-party trust | Swig program + its upgrade key | Our program + our upgrade key (multisig) |
| Audit | Swig's | **Ours is required** before mainnet |

5a stays as it is until 5b is proven on devnet. There is no automatic migration of funds: a user withdraws from the
Swig wallet to their own wallet and deposits into the vault. That is two signatures, shown in the UI.

## 3. Accounts

The same layout as `TRADING_VAULT_DESIGN.md` §4.1, with these changes for sells:

```
Config  ["config"]
  admin            // Squads multisig: only revoke executors and pause_all; no instruction moves funds
  paused_all, revoked[8]
  swap_programs[2] // fixed at init: devnet = Raydium CPMM (DRaycpLY…), mainnet = Jupiter v6
  wsol_mint

Vault   ["vault", owner]
  owner, executor (default = off), paused
  policy: { max_buy, daily_buy_cap, daily_sell_count, expires_at (≤ 30 days),
            allow_sells, sell_floor_bps, mint_rules, max_slippage_bps }
  day_start, bought_today, sells_today

Position ["pos", vault, mint]          // NEW: only tokens bought by automation can be sold by automation
  amount       // tokens received by automated buys, minus tokens sold
  cost         // lamports paid for `amount` (reduced pro rata on each sell)
  opened_ts

Receipt ["exec", vault, signal_sig_hash]   // replay guard, closable after 2 days
```

**Why `Position`.** The executor may only sell what automation bought. Tokens the owner deposited by hand are never
touched. If the owner withdraws some tokens, `amount` is capped at the vault's real balance at sell time.

## 4. Instructions

`create_vault`, `withdraw` (any mint, any time, to the owner only), `set_policy`, `set_executor`, `pause/resume`,
`close_receipt`, `admin_revoke`, `admin_pause_all` and `close_vault` are as in the design doc. New or changed:

- `execute_buy(signal, amount_in, min_out, route)`. As `execute_swap` in §4.3, buy direction only (WSOL → token). On
  success it creates or adds to `Position`.
- `execute_sell(signal, share_bps, min_out, route)` is the new one. It sells
  `amount_in = Position.amount × share_bps / 10000` (token → WSOL).

### 4.1 `execute_sell` checks (all on-chain)

1. Signer is `vault.executor`, not revoked; vault and config not paused; `now < expires_at`; `allow_sells`.
2. Freshness: `|now − signal_ts| ≤ 120 s`. Replay: the receipt is created with `init`, so each signal executes once.
3. `Position` exists for the mint; `1 ≤ share_bps ≤ 10000`; `amount_in ≤ min(Position.amount, vault ATA balance)`.
4. Rate limit: `sells_today < daily_sell_count`, with the day window reset after 24 h.
5. Account fence: the CPI target is in `Config.swap_programs`. The only vault-owned token accounts passed are the
   token ATA and the WSOL ATA.
6. Snapshot the balances, delegate and close authority of both ATAs.
7. **CPI** with the vault PDA as signer.
8. Post-checks:
   - the token balance fell by at most `amount_in`;
   - WSOL rose by at least `min_out`;
   - both ATAs still belong to the vault, with no delegate and no close authority.
9. **Sell floor (optional, owner-set):** if `sell_floor_bps > 0`, the WSOL received must be at least
   `cost × share_bps/10000 × sell_floor_bps/10000`. Example: 5000 = never sell below 50% of the price paid.
10. Update `Position` (amount and cost pro rata; close it at zero and return the rent) and `sells_today`. Emit `Sold`.

Any failure reverts everything.

### 4.2 The main residual risk, stated plainly

The program cannot know a fair price (no oracle exists for new tokens). A **stolen executor key** could sell open
positions through a pool it controls, at a bad price. Buys are bounded by the caps; sells are not, unless the owner
sets a floor. On-chain limits on this:

- only automation-bought positions can be sold (check 3), never the rest of the vault;
- at most `daily_sell_count` sells per day (default 5);
- the optional sell floor (check 9) bounds the loss per position. Its cost is that a real stop-loss below the floor is
  refused, and the user then sells by hand;
- revocation: the owner (`set_executor(default)`) or the admin (`admin_revoke`) stops it in one transaction, and the
  owner can always withdraw.

Value at risk with a stolen key: `daily_buy_cap` per day, plus the open automated positions (or at most
`1 − sell_floor` of their cost, when a floor is set). Never more than what is in the vault, and nothing outside it.

## 5. Executor changes (server)

The scheduled job (`src/lib/swig/executor.ts`, every minute) stays. A sibling `src/lib/vault/executor.ts` handles
vault automations. It reuses:

- the leader signal cache;
- the claim-once row in `CopyExecution` (unique automation + signal);
- confirm/settle;
- the low-funds stop.

For a sell signal (`parse.ts` already gives `soldShareBps`):

1. A `Position` must exist; otherwise the signal is skipped (`nothingToSell`).
2. `share_bps = leader soldShareBps`. A full exit by the leader means a full exit here.
3. Quote (CPMM on devnet, Jupiter on mainnet).
4. `min_out = quote × (1 − max_slippage_bps)`.
5. Build `execute_sell`, simulate, and check the simulated WSOL increase, then send.

Data:

- `CopyAutomation` gets a `kind` (`swig` | `vault`).
- `CopyExecution` gets a `side`.
- One migration, additive only.

## 6. UI

The same card (`copy-automation.tsx`), with a choice:

- "Buys only (Swig)": what exists today;
- "Buys and sells (vault, devnet test)": create vault → deposit → policy (caps, sell count, optional floor, expiry)
  → turn on.

It also shows:

- open positions with their cost;
- a "Sell now" button for each position (the owner's own swap, outside automation);
- "Withdraw all";
- the risk banner from §4.2.

Texts go in all 6 locales, and the risk page gets a sell paragraph.

## 7. Tests (each stage runs all of them)

- **Rust unit:** policy validation, day window, pro-rata cost arithmetic, overflow.
- **LiteSVM with the real CPMM binary** (as `swig-cpmm.svm.test.ts`):
  - buy then partial and full sell;
  - every refusal of §4.1 with its error code;
  - replay;
  - stale signal;
  - selling more than the position;
  - selling tokens the owner deposited by hand;
  - a route that sends output elsewhere (min_out revert);
  - a route touching a third vault ATA;
  - a delegate left behind;
  - floor refusal;
  - withdraw while paused or revoked;
  - close_vault with a balance left.
- **Mock swap program:** malicious routes that the real CPMM cannot produce.
- **Server:** unit tests for sell sizing and the instruction check; DB tests for the replay guard; e2e for the card.
- **Devnet:** real transactions with the funded test wallet. Mainnet-readiness is claimed only from those
  signatures.

## 8. Stages (small, reviewable; each one committed, tested and documented)

| # | Stage | Result |
|---|---|---|
| S1 | Program skeleton: config, vault, withdraw, set_policy, set_executor, pause, admin stop | LiteSVM tests |
| S2 | `execute_buy` through the CPMM CPI + Position | Real-CPMM tests |
| S3 | `execute_sell` + floor + sell count | Real-CPMM tests + mock attacks |
| S4 | Devnet deploy (own workflow, like `launchpad-devnet.yml`) | Program ID on devnet |
| S5 | Server executor for vaults + migration | Unit/DB tests |
| S6 | UI + translations + risk text | e2e |
| S7 | Live devnet run: buy and sell copied from a test leader | Explorer links in the docs |
| — | Mainnet (Jupiter CPI, mainnet fork test) | **Not in this plan**: needs audit + legal review |

Rough effort: S1–S3 ≈ 1.5–2 weeks of work, S4–S7 ≈ 1 week. An audit is about 15,000–40,000 USD (market range, not a
quote).

## 9. Decisions needed from the owner

1. Approve building 5b (the custom vault program) on **devnet only**, in stages S1–S7.
2. Sell floor default: **off** (follow the leader fully; risk shown) or **on at 50%**? Suggested: off, with the
   option visible in the policy form.
3. `daily_sell_count` default: suggested 5.
4. Devnet deploy needs a new program key and SOL on the devnet deployer wallet (like the launchpad). Use the same
   deployer as the launchpad?
5. Keep 5a (Swig, buys only) alongside 5b, or remove it once 5b works on devnet? Suggested: keep both until the audit.

**Decisions (2026-12-09, owner agreed to the suggestions):** devnet only, S1–S7; sell floor off by default (visible
in the form); 5 sells per day by default; devnet deploy with the launchpad's deployer wallet; 5a stays until the audit.

## 10. Progress log

- **S1 (done):** `programs/ozran-trading-vault`: config with stop-only admin and fixed swap programs, vault,
  policy validation, executor set/revoke, pause, owner-only withdraw (never blocked), close. Tests: 4 Rust unit
  + 7 program tests (`cargo test -p ozran-trading-vault`), run in CI with an SBF build (no deploy).
  Changes against §3:
  - the config PDA is `["config", admin]` and the vault PDA is `["vault", config, owner]`. A vault stays bound to the
    config it chose, so nobody can take over a config by initialising it first;
  - withdraw needs the owner's token account to exist. The app creates it in the same transaction, so the executor
    or a stranger can never make the owner pay rent.
  - (A provisional program ID was declared in S1; S4 replaced it with the deployed one.)
- **S2 (done):** `execute_buy` + `Position` + `close_receipt`. Tests (`tests/cpmm.rs`) call the **real Raydium CPMM devnet
  binary** by CPI (SwapBaseInput runs inside the vault call):
  - buys within the cap; the fourth buy is refused at 0.3 SOL a day; the window resets after 24 h;
  - replay refused; stale and future signals refused;
  - over-limit, zero `min_out`, a non-config swap program (SPL Token), a token with a mint authority, and WSOL as
    the "token" are all refused;
  - a different signer, pause, `paused_all`, revocation and expiry all stop it;
  - hostile routes revert: output sent to the executor's own account (`MinOutNotMet`), a route amount above
    `amount_in` (`OverSpent`), and a third vault token account in the route (`FenceViolation`);
  - receipts close only after 2 days, to the payer, and the old signal stays refused afterwards;
  - the owner withdraws the bought tokens.

  CI fetches the CPMM binary for these tests. Limitations:
  - the program is tested natively (host build) calling the real CPMM binary. The on-chain (SBF) build is compiled in
    CI but runs on a cluster only from S4;
  - classic SPL tokens only.
- **S3 (done):** `execute_sell`, with the same pre and post checks as a buy. Tests (real CPMM):
  - sells follow the leader's share (50%, then a full exit);
  - tokens the owner deposited by hand are never sold;
  - a full exit closes the position and returns its rent to the payer;
  - replay refused; no position, an invalid share or a stale signal refused;
  - hostile routes revert: selling more than the share (`OverSpent`), proceeds sent to the executor (`MinOutNotMet`);
  - the sell floor refuses a sale below it (`FloorNotMet`) and lets one above it through;
  - the daily sell count and sells-off are enforced, and the count resets on a new day;
  - `close_vault` is refused while a position is open.

  Totals: 7 unit + 7 program + 7 real-CPMM tests.
- **S4 (done): deployed on devnet** by the `Trading vault program (Devnet)` workflow (manual, devnet only; it has no
  mainnet counterpart). The first run generated a one-off program key inside the job; upgrades need only the deployer.
  - Program: [`5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg`](https://explorer.solana.com/address/5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg?cluster=devnet)
    (upgrade authority: the devnet deployer `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK`).
  - Config: [`A7C6bFcHK2DgDSN9ff81N24PLWnE7gB5eKKtkhUht1RS`](https://explorer.solana.com/address/A7C6bFcHK2DgDSN9ff81N24PLWnE7gB5eKKtkhUht1RS?cluster=devnet)
    (admin: the same deployer, stop-only; swap program: Raydium CPMM devnet). Created by transaction
    [`cYsHW5rp…`](https://explorer.solana.com/tx/cYsHW5rpmcp2DMyCTd1pMpV8xbHVnXktKYtf6TMGLhMp2xbBRWfdTx28tnYfgZqhay214chimmf8KhvaZ8RgN85?cluster=devnet)
    (finalized, checked over RPC).
- **S5 (done): server executor for vaults.**
  - `src/lib/vault/program.ts`: addresses, decoders, owner and executor instruction builders.
  - `src/lib/vault/plan.ts`: vault check, sell plan, sell sizing identical to the program's.
  - `src/lib/vault/server.ts`: chain reads.
  - `src/lib/vault/executor.ts`: buys and sells through CPMM on devnet. The scheduled job dispatches automations of
    kind `VAULT` here.
  - `/api/copy-trade/automation` takes `kind: "vault"` and enables only after reading the vault back from chain
    (owner, config, executor, not paused, expiry ≤ 30 days, cap ≤ 5 SOL/day).
  - Migration `20261209181500_copy_automation_vault`, additive: `CopyAutomation.kind`, unique per
    (user, network, kind), and `CopyExecution.side`.

  Server-side rules:
  - signals older than 110 s are not claimed, since the program refuses them after 120 s;
  - sells copy the leader's sold share, only when the follow has "copy sells" on, the vault allows sells and an
    automated position exists.

  Tests:
  - `tests/unit/vault-plan.test.ts` (discriminators, layouts, account order, rules);
  - `tests/integration/trading-vault.svm.test.ts`: the **binary deployed on devnet**, fetched by
    `scripts/fetch-programs.ts`, run in LiteSVM with the real CPMM binary, driven by the same builders the server
    uses. It covers buys, the cap, replay, stale signals, sells (50%, then exit), position close, a hostile route,
    pause, and owner withdraw and close.
- **S6 (done): UI.** `src/components/trade/vault-automation.tsx` on the copy-trade page. It is shown only where the
  program is deployed (devnet).
  - It lets the user:
    - create the vault;
    - deposit and withdraw SOL;
    - **withdraw everything**;
    - set the limits form (cap, per trade, days, copy sells or buys only, sells per day, sell floor), then turn it on
      with **one signature** (policy + executor + resume);
    - pause (on-chain and server) or revoke the executor;
    - see the tokens, with cost for automated positions, labelled "deposited by you" for the rest, each with
      "Move to my wallet";
    - see the activity, with buy and sell sides.
  - It shows the residual-risk banner from §4.2.
  - Texts are in 6 locales, and the risk page has a new "Automated sells" section.
  - Tests: e2e checks the API reports the devnet program and config and none on mainnet, refuses to enable without
    server configuration, and validates input. Totals: Playwright 151 passed, Vitest 175 passed.
- **S7, part 1 (done): live devnet buy and sell through the deployed program.**
  - Workflow `Trading vault program (Devnet)` with `mode=smoke`, run
    [48373904937](https://github.com/shahrozrzm/OZRAN/actions/runs/48373904937), script
    `scripts/vault-devnet-smoke.ts`.
  - Setup: a throwaway token with no authorities and a CPMM pool with 0.3 SOL. The owner (the devnet deployer)
    deposited 0.05 SOL into vault `AunyYdKBhLiWhBvMshhUKALmgogviaX2bh7WEgAf37Sq`, signed limits of 0.02 SOL per buy
    and 0.05 SOL a day, and authorised a throwaway executor generated in the run.
  - Transactions, checked over RPC (`err: null`; logs show `ExecuteBuy`/`ExecuteSell`, then CPMM `SwapBaseInput`):
    - buy 0.02 SOL:
      [`3ZKDPCZc…`](https://explorer.solana.com/tx/3ZKDPCZcTZrY7g5P2iwtrGjPT642ho6s3Dh9ZQ4yV1SgQSWxcC4cLEgoUQAbm3LSYjF7zTRQwu5iwUW112tC1srK?cluster=devnet).
      The vault received 31,176,746,366 units against a minimum of 30,864,978,902.
    - sell 100%:
      [`3AGZyKjW…`](https://explorer.solana.com/tx/3AGZyKjW7drnAxQzvTzaVEwTbDcgLAD81JZMdFgGxSP5JN5s5trFFHS93X4RZcegNN2RmqyXwY8NEFdVj7rGSnD6?cluster=devnet).
      WSOL went up 0.019905840 against a minimum of 0.019707273, and the position closed.
    - owner revoke and withdraw all:
      [`5xe5yH6b…`](https://explorer.solana.com/tx/5xe5yH6bR5qX39xifVfvcdqbgcAakap6fyfTZDfkHBBhyaH8doHoEY6MhTKR6uwR8PA79XVzvHMHiJTMe2ogCiCa?cluster=devnet).
- **S7, part 2 (done 2026-12-10): the server executor, live on devnet.**
  - Workflow `Devnet evidence` with `mode=executor`, run
    [48505952288](https://github.com/shahrozrzm/OZRAN/actions/runs/48505952288), script
    `scripts/vault-executor-devnet-live.ts`: 15 checks PASS, 0 FAIL.
  - The production code path decides, builds, simulates and sends every copy: `runCopyAutomation()` →
    `runVaultAutomation()` → `leaderSignals()` reading a throwaway leader's real CPMM swaps.
  - It runs against a throwaway Postgres service in the CI job, with an executor key generated in the run and never
    stored. The production `SWIG_EXECUTOR_KEY` is not needed and was not used.
  - Copied buy `3UuVc2Wg…` (0.005 SOL, the follow's fixed size) and copied sell `PYpuRvt9…` (100%, position closed).
    Both are confirmed with `err: null`, and both database rows are marked CONFIRMED by the job's own confirmation step.
  - Replay: a second job run does not claim the same signal again, and an `execute_buy` with the same signal is refused
    on-chain (its receipt account already exists).
  - Pause: the owner pauses the vault. The job switches the automation off with the reason
    "Stopped: the vault changed (paused)", and the program refuses the executor (`ExecutionPaused`).
  - Revoke: the owner revokes the executor, and the program refuses it (`NotExecutor`).
  - The owner then withdraws everything.
  - **Two bugs found by this run and fixed, each with a regression test that fails without the fix:**
    1. A stopped automation lost its stop reason: the dispatcher cleared `lastError` after the run.
    2. A rate-limited RPC read after a signal was claimed marked the signal FAILED, so a leader's **exit was never
       copied**. Transient RPC errors now release the claim, and the next run retries. This is safe because of the
       program's per-signal receipt. The Swig path has no on-chain receipt, so it keeps FAILED and never risks a
       double buy.
  - Still open: the production Worker's executor (secrets `COPY_AUTOMATION_NETWORKS`, `SWIG_EXECUTOR_KEY`) is not
    switched on. That is the operator's decision.
