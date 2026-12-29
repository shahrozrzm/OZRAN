# Copy-trading bot upgrade: plan

- **Status:** plan only, nothing changed. Written 2026-12-10, based on the code at `350d519`. Waiting for the owner's decisions (§6).
- **Rules that do not change:**
  - non-custodial, with a per-user vault;
  - the executor can only swap inside the user's vault, within on-chain limits;
  - the owner can always withdraw, pause or revoke;
  - every signal runs at most once;
  - **Mainnet automation stays refused in code** (`MAINNET_AUTOMATION_ALLOWED = false`) until the independent audit, legal review and Squads authority are done.

## 1. What exists today (with evidence)

| Part | State |
|---|---|
| Manual copy: signals from a leader's swaps, user signs each copy | Live on Mainnet and Devnet |
| Paper mode, leader track record | Live |
| Swig automation (buys only) | Built and tested in LiteSVM with real Swig. Not sent on a live cluster |
| OZRAN trading vault (buys **and** sells, on-chain limits, per-signal receipt) | Devnet program `5PTATNYp…`. Live server executor run: 15/15 PASS (run 48505952288) |
| Executor in production | **Off**: `COPY_AUTOMATION_NETWORKS` and `SWIG_EXECUTOR_KEY` are not set |

## 2. Gaps found

| # | Gap | Effect today |
|---|---|---|
| G1 | **Slow signals.** The job runs once a minute and polls `getSignaturesForAddress` for each leader | A copy lags the leader by 1–2 minutes. The program refuses signals older than 120 s, so some copies are **missed** entirely, and the entry price is worse on fast-moving tokens |
| G2 | **Thin safety filters.** Checks today: no mint or freeze authority, price impact, age of the signal | No minimum liquidity, no "can this token be sold?" check (honeypot), no block-list, no minimum pool age |
| G3 | **Exits only follow the leader.** Sells copy the leader's sold share. The only extra protection is a sell floor | No stop-loss or take-profit. If the leader never sells, or sells into a token that has already collapsed, the follower holds |
| G4 | **No account-level risk limits** beyond the daily SOL cap | No daily loss limit, no maximum open positions, no automatic pause after repeated failures |
| G5 | **No OZRAN fee on automated trades**, and OZRAN pays the network fees | Not sustainable on Mainnet. The manual pool/Jupiter trades already charge 0.3 % |
| G6 | **The vault program only knows Raydium CPMM** (Devnet) | It cannot route through Jupiter, so it cannot reach most Mainnet liquidity |
| G7 | **Executor operations:** one hot key, no balance alert, no rotation runbook | A drained or stolen executor key stops all automation. The limits cap the damage, but nobody is told |
| G8 | **User feedback:** no notification for each automated trade, no P&L per leader on the vault card | Users do not see what the bot did until they open the page |

## 3. What gets built, in stages

Every stage is a separate set of small commits, with tests and docs. Each stage runs on Devnet first. Stages A and B need **no program change**.

### Stage A: faster and safer (server only, Devnet)

1. **Webhook signals (G1).** A Helius webhook on the followed leader addresses calls `POST /api/copy-trade/hook` when a leader trades.
   - The endpoint checks a shared secret (`HELIUS_WEBHOOK_SECRET`, a new GitHub secret set by the owner).
   - It never trusts the webhook body: it reads the transaction again from RPC and runs the same parser and the same rules as today.
   - The per-minute job stays as a fallback.
   - Target: copy within about 5–15 s.
   - Test: replaying the same webhook twice copies once (existing DB claim plus on-chain receipt).
2. **Safety filters (G2):**
   - **minimum pool liquidity** (default 5 SOL on Mainnet; configurable, never below the default);
   - **sell-route check before buying:** quote the reverse trade and skip the token if it cannot be sold, or if the round trip loses more than X %;
   - **minimum pool age** (default 10 min);
   - an **admin block-list** of mints and leaders.
   - Each skip is recorded with its reason and shown to the user.
3. **Account risk limits (G4):**
   - maximum open positions per vault (default 5);
   - daily realised-loss limit: pause automation when today's losses pass X % of the deposit;
   - automatic pause after 3 failed executions in a row.
   - All are server-side, on top of the on-chain caps, which remain the hard limit.
4. **Notifications (G8):**
   - a web push and an in-app notification for each automated buy, sell, skip-with-reason and auto-pause (users opt in; the existing push system);
   - P&L per leader on the vault card.
5. **Executor operations (G7):**
   - the uptime monitor also alerts when the executor balance falls under 0.05 SOL;
   - a runbook for rotating the executor key (new key → `set_executor` prompt for users → old key revoked);
   - a separate executor key per network.

### Stage B: exits (server only, Devnet)

6. **Take-profit and stop-loss per position (G3).** The user chooses, for example, TP +50 %, SL −30 %, and an optional trailing stop.
   - The executor checks automated positions every run and sells when a level is hit.
   - **Program limit:** today `execute_sell` needs a leader signal, and the receipt is keyed on it. Two ways:
     - (a) a program change: a `self_exit` signal kind, still with an on-chain receipt and the same floor and limits;
     - (b) no program change: TP/SL sells only notify the user, who sells with one click.
   - **Recommendation:** (b) first, then (a) in stage C, so it is covered by the audit.

### Stage C: program changes (Devnet, then audit)

7. **OZRAN fee on automated trades (G5).**
   - Add `fee_bps` to the vault config, capped on-chain (for example 1 %).
   - `execute_buy`/`execute_sell` transfer the fee to the fixed treasury in the same instruction.
   - The user sees it before enabling, and it can never exceed the cap.
   - It can also cover the executor's network fees.
8. **Self-exit signal** for TP/SL (from step 6a).
9. **Jupiter route (G6).**
   - Add Jupiter to the config's allowed swap programs.
   - The existing fence (output must arrive in the vault, `min_out`, no spending above `amount_in`) applies unchanged.
   - Tests against a Mainnet fork (LiteSVM with Jupiter and real pools), never against real Mainnet.
10. Re-run the 1,500+ account-substitution and hostile-route tests for every new instruction.
11. Redeploy on Devnet, run the live executor evidence again, and verify the build.

### Stage D: Mainnet (only after all of these)

- Independent audit of the vault program **and** the executor service (`docs/AUDIT_PACKAGE.md`).
- Squads 2-of-3 as upgrade authority and config admin.
- Legal review: automated trading for users may be regulated where you operate.
- A reviewed commit that changes `MAINNET_AUTOMATION_ALLOWED`.
- **Closed beta:** your own wallet first, then a few invited users. Low caps (for example 0.1 SOL a trade, 0.5 SOL a day), with every trade checked and recorded in `docs/EVIDENCE.md`.

## 4. Estimates (rough)

| Stage | Size | Needs from the owner |
|---|---|---|
| A | about 3–5 working sessions | Helius webhook secret (GitHub secret), decisions in §6 |
| B (option b) | about 1–2 sessions | TP/SL defaults |
| C | about 4–6 sessions, plus a Devnet redeploy | Fee level and cap |
| D | weeks; mostly the audit and legal timeline | Audit firm, lawyer, Squads signers |

Running costs added:
- Helius webhooks are included in the paid Helius plans; the free plan limits the number of addresses.
- The executor needs a small SOL balance for network fees.

## 5. Risks stated plainly

- Copy trading copies the leader's risk. No filter makes a token safe, and the UI must keep saying so.
- A stolen executor key can still spend up to each user's on-chain cap per window into a route it chooses, within the fence. Revocation and low caps are the real protection.
- Faster copying (webhooks) adds a public endpoint. It is authenticated, rate-limited and never trusted for data, because every transaction is re-read from RPC.
- TP/SL executed by the server depends on the server running. The on-chain sell floor still protects the worst case.

## 6. Decisions needed

1. Approve stage A (server only, Devnet)?
2. TP/SL: (b) notify-and-one-click first (recommended), or go straight to (a), the program change?
3. Fee on automated trades: what level (suggested 0.3 %, the same as manual trades) and what on-chain cap (suggested 1 %)?
4. Defaults: minimum liquidity 5 SOL; minimum pool age 10 min; maximum 5 open positions; pause at a 20 % daily loss; 3 failures → pause.
5. Should the production executor be switched on for **Devnet only** after stage A, so you can try it on the live site with Devnet SOL?

## 7. Decisions taken (owner, 2026-12-10)

All five recommendations approved: stage A on Devnet; TP/SL option (b); fee 0.3 % with a 1 % on-chain cap (stage C);
the defaults in decision 4; the production executor switched on for Devnet only after stage A.

## 8. Progress log

### A1 step 1: pre-buy screens and block-list (done)

What it does (buys only; sells are never screened or blocked, so a user can always exit):

| Screen | Rule | Skip reason |
|---|---|---|
| Block-list | the leader or the token is on the admin block-list (all networks or this one) | `blockedLeader`, `blockedMint` |
| Liquidity | SOL side of the pool ≥ 5 SOL on Mainnet, ≥ 0.5 SOL on Devnet (test pools are small) | `lowLiquidity` |
| Pool age | the pool's `open_time` is at least 10 minutes ago | `newPool` |
| Round trip | buying and selling straight back would lose more than 10 % | `roundTrip` |

On a constant-product pool the price impact of a buy and an immediate sell cancels out, so the round trip measures the
pool's fees (trade fee plus creator fee on both legs). Price impact itself stays covered by the existing impact screen.

Files:
- `src/lib/copy-trade/screens.ts` (new): `SCREEN_DEFAULTS`, `roundTripLossBps`, `screenPool`, `blockedReason`.
- `prisma/schema.prisma` + `prisma/migrations/20261210164125_copy_block/` (new table `CopyBlock`, additive).
- `src/app/api/admin/copy-blocks/route.ts`, `src/app/api/admin/copy-blocks/[id]/route.ts` (new): list, add, remove;
  permission `admin.settings.manage`; every change is in the audit log.
- `src/components/admin/copy-blocks.tsx` (new), `src/components/admin/admin-center.tsx`: admin tab "Copy block-list".
- `src/lib/vault/executor.ts`, `src/lib/swig/executor.ts`: block-list before the claim is used, pool screens after the
  pool is read; the skip is recorded once in `CopyExecution` (the replay guard is unchanged).
- `src/components/trade/vault-automation.tsx`, `src/components/trade/copy-automation.tsx`: skip reasons are now
  translated in the history list (they were shown as raw codes).
- `src/messages/*.json` (6 locales), `scripts/gen-openapi.ts`, `src/openapi/openapi.json`.
- Tests: `tests/unit/copy-screens.test.ts` (9), `tests/integration/copy-blocks.db.test.ts` (4),
  `tests/integration/vault-executor-screens.db.test.ts` (4). Mutation check: with the two executor hooks removed,
  all 4 executor tests fail.

Limitations:
- Mainnet buys go through Jupiter, which returns a route, not a pool; the pool screens apply to the Devnet CPMM route
  only. Mainnet automation stays off (`MAINNET_AUTOMATION_ALLOWED = false`) and needs this closed before stage D.
- A pool whose creator set `open_time` in the past passes the age screen; the liquidity and round-trip screens still apply.
- Screens are server-side checks. The on-chain limits (caps, sell floor, mint rules, fence) are unchanged and remain the
  protection that holds if the server is wrong.

### A1 step 2: risk limits (done)

| Limit | Rule | Effect |
|---|---|---|
| Open positions | the vault's on-chain `open_positions` counter is 5 or more and the token is not already held | buy skipped, reason `maxPositions` (adding to a held position is still allowed) |
| Failures in a row | the last 3 trades since the automation was turned on all `FAILED` (skips do not count) | automation stopped: "Stopped: 3 failed trades in a row" |
| Daily loss | realised P&L of vault sells in the last 24 h (and since turned on) is a loss of 20 % or more of the vault's SOL before the window | automation stopped: "Stopped: daily loss limit reached (20% in 24 h)" |

Turning the automation on again is the owner's explicit reset: failures and losses before that moment are not counted.
Realised P&L is stored per sell in the new column `CopyExecution.pnlLamports`: the SOL the pre-send simulation says the
sale returns, minus the on-chain cost of the tokens sold (same pro-rata rounding as the program). It is cleared when
the transaction fails. The base for the 20 % leaves out SOL locked in open positions, so the limit trips early, never late.

Files:
- `src/lib/copy-trade/risk.ts` (new): `RISK_DEFAULTS`, `failureStreak`, `dailyLossTripped`, `costShare`.
- `src/lib/copy-trade/risk-server.ts` (new): `currentFailureStreak`, `realisedPnl24h`.
- `prisma/schema.prisma` + `prisma/migrations/20261210165218_copy_execution_pnl/` (one nullable column, additive).
- `src/lib/vault/executor.ts`: all three limits; `send` now returns the simulated gain; sells record `pnlLamports`.
- `src/lib/swig/executor.ts`: the failure-streak stop; `pnlLamports` cleared when a sent trade fails.
- `src/messages/*.json`: `copyTrade.bot.skip.maxPositions` in 6 locales.
- Tests: `tests/unit/copy-risk.test.ts` (4), `tests/integration/vault-executor-risk.db.test.ts` (5). Mutation check:
  removing each of the three limits from the vault executor makes one of those tests fail.

Limitations:
- The Swig executor only buys, so it has no realised P&L and no daily-loss limit, and it keeps no on-chain position
  counter, so the position limit applies to vault automations only. Its failure stop uses the same tested helper, but
  has no executor-level test (the Swig wallet loader would need a mock).
- P&L comes from the simulation, not the landed transaction. The landed result can differ within the slippage limit;
  the on-chain `minOut` bounds how much worse it can be.
- The stop reasons are English text in `lastError`, as the existing stop reasons are.

### A2: webhook signals (done in code; needs the owner's secret to switch on)

What it does: when a followed wallet makes a transaction, Helius calls `POST /api/copy-trade/hook?network=devnet` and
the executor runs at once for the users who follow that wallet, instead of waiting up to a minute for the cron.

Safety:
- Off (404) unless `HELIUS_WEBHOOK_SECRET` is set (at least 32 characters). Helius sends it in the `Authorization`
  header; it is compared in constant time (both sides hashed first). Wrong or missing → 401.
- The payload is never trusted. Only the wallet addresses it mentions are read (`hookAddresses`, capped at 100
  transactions × 64 keys), and only to choose which followed leaders to look at. Their transactions are re-read from RPC
  by the same code the cron uses, so every check, screen, risk limit and the replay guard apply unchanged. A forged
  payload can at most make the executor look at a wallet early.
- Answers 200 with `off: true` when automation is off for that network (Mainnet is refused in code), so Helius does
  not retry pointlessly. Rate limit 120 requests per minute per IP; body capped at 1 MB.
- New: one executor run per network at a time (`JobLease`, 120 s expiry, freed when the run ends or throws). Before
  this, a slow cron run could overlap the next one; with the webhook, overlaps would be common. A busy run is skipped
  and the next cron or webhook picks the signal up.
- The cron is unchanged and stays the fallback.

Files:
- `src/app/api/copy-trade/hook/route.ts` (new), `src/lib/copy-trade/hook.ts` (new), `src/lib/server/lease.ts` (new).
- `prisma/schema.prisma` + `prisma/migrations/20261210172127_job_lease/` (new table `JobLease`, additive).
- `src/lib/swig/executor.ts`: `runCopyAutomation(nowMs, scope)` runs each network under the lease; a scope limits a
  run to the followers of given leaders. `src/lib/vault/executor.ts`: the same leader filter.
- `.github/workflows/deploy-cloudflare.yml`: syncs `HELIUS_WEBHOOK_SECRET` to the Worker. `docs/ENVIRONMENT.md`.
- Tests: `tests/unit/copy-hook.test.ts` (4), `tests/integration/job-lease.db.test.ts` (3),
  `tests/integration/copy-hook.db.test.ts` (6). Mutation check: removing the secret check, the follower filter or the
  lease each makes a test fail.

To switch it on (owner):
1. Make a random secret of at least 32 characters (for example a password manager's generator).
2. GitHub → Settings → Secrets and variables → Actions → New repository secret: `HELIUS_WEBHOOK_SECRET` = that value.
   The next deploy copies it to the Worker.
3. Helius dashboard → Webhooks → New webhook: network Devnet; type Enhanced; URL
   `https://ozran.nova-eb45ca.workers.dev/api/copy-trade/hook?network=devnet`; Authentication Header = the same value;
   account addresses = the leader wallets users follow (Devnet).
4. The executor itself must also be on (`COPY_AUTOMATION_NETWORKS=devnet` and `SWIG_EXECUTOR_KEY`), otherwise the
   webhook answers `off: true` and does nothing.

Limitations:
- The webhook's address list is kept on Helius by hand; new leaders that users follow are covered by the cron until
  they are added there. Keeping it in sync automatically through the Helius API is a later step.
- Not yet tested against a live Helius delivery (needs the secret and the executor switched on).

### A3 part 1–3: notifications, executor balance alert, key-rotation runbook (done)

Notifications (new type `COPY_TRADE`, in-app plus web push / email where the user turned those on):
- A trade the executor sent is announced when it settles: bought, sold (with the realised result), or did not
  complete (failed on-chain or never landed). These follow the user's "transaction status" preference.
- Skipped trades: at most one summary per user per hour ("N trades were skipped…"), so a busy leader cannot flood.
- Bot stopped (3 failures, daily loss, vault changed, Swig roles changed): always sent, whatever the preferences.
- A failing notification never breaks a run (each call is guarded).

Executor balance:
- `/api/status` adds "Copy bot executor (Devnet)" while automation is on: down below 0.005 SOL (the executor then
  stops sending, as before), degraded below 0.05 SOL. The public status page shows the balance.
- The uptime monitor (every 15 min) fails the run, so GitHub emails the owner, when it is down; warns when degraded.

Runbook: `docs/OPERATIONS.md` §5 (planned rotation and leak response). Also corrected §4: `admin_revoke` refuses a
key in every vault of the config, not "for one vault".

Files: `src/lib/copy-trade/notify.ts`, `src/lib/copy-trade/executor-health.ts` (new); `src/lib/server/notify.ts`
(`always` option); `src/lib/swig/executor.ts`, `src/lib/vault/executor.ts`; `src/app/api/status/route.ts`;
`src/components/site/status-board.tsx`; `scripts/uptime-check.mjs`; `prisma/migrations/20261210174455_copy_trade_notification/`
(enum value, additive); messages in 6 locales.
Tests: `tests/integration/copy-notify.db.test.ts` (3), `tests/integration/status-executor.test.ts` (2),
`tests/unit/executor-health.test.ts` (1), `tests/unit/uptime-check.test.ts` (+1). Mutation check: removing the
confirmation notice or the `always` override makes a test fail.

### A3 part 4: results by leader (done) and a fix to the A1 position limit

- `GET /api/copy-trade/automation` returns `vault.leaders`: per followed leader, confirmed buys and the SOL spent,
  confirmed sells and their realised result (`src/lib/copy-trade/leader-pnl.ts`). The vault card shows it.
  Open positions have no result yet; the note under the list says so.
- Fix: the vault program decrements `open_positions` only when the executor sells a whole position. `withdraw` (the
  owner moving tokens out) does not touch position records, so the counter can stay high after manual exits, and the
  A1 limit could then block buys for good. The counter is now treated as an upper bound: at 5, the executor counts the
  tokens this automation bought that the vault really still holds (one `getMultipleAccounts` call) and uses that.
  Tests: `tests/integration/vault-executor-risk.db.test.ts` (held → refused; moved out → allowed), `tests/unit/leader-pnl.test.ts`.
- Program-level gap noted for stage C: there is no owner instruction to close a position record. Worth adding with
  the other program changes so the counter and `cost` stay exact.

### A3 part 5: take-profit / stop-loss alerts with one-click sell (done; option b, Devnet)

Decision 7 (b): the bot never sells on a price target. It tells the owner, who sells with one click and signs.

- Settings: the vault card has two optional fields, "take profit at +x %" (1–1000 %) and "stop loss at −x %"
  (1–95 %). `PATCH /api/copy-trade/automation` saves them on the user's own vault automation (404 if none), checks
  the ranges, resets the check timer and writes audit `copy.automation.exits`.
- Check (`checkExits` in `src/lib/vault/executor.ts`, decision in `src/lib/copy-trade/exits.ts`): at most every
  5 minutes per automation, for up to 5 tokens this automation bought that the vault still holds, it quotes selling
  the held amount on the CPMM pool and compares that with the position's on-chain cost (pro rata if part was moved
  out). Reaching a threshold creates a `CopyAlert` row; its unique key (automation, mint, kind, position open time)
  makes the alert fire once per position and kind. A new position on the same token can alert again.
- Notification: always sent (not muted by preferences), links to `/app/trade/copy?sell=<mint>`. That row is
  highlighted and has "Sell now": the browser quotes the pool (1 % slippage), shows the quote in a confirmation, then
  one transaction withdraws the tokens from the vault to the owner's wallet and sells them. The owner's wallet signs;
  the server holds no key for this.

Limitations:
- Alerts run only while the automation is on and healthy (a stopped, paused or changed vault skips the check).
- Devnet CPMM pools only, as for the bot's trades. The value is a quote, not a price guarantee.
- The one-click sell uses `withdraw`, which leaves the position record on-chain. The executor's held-positions count
  (part 4) already handles that; the owner close-position instruction stays a stage C item.
- At most 5 positions are checked per run; with more, the most recently bought tokens are checked first.

Files: `src/lib/copy-trade/exits.ts` (new); `src/lib/copy-trade/notify.ts` (`notifyCopyExit`);
`src/lib/vault/executor.ts`; `src/app/api/copy-trade/automation/route.ts` (PATCH); `src/components/trade/vault-automation.tsx`;
`prisma/schema.prisma` + `prisma/migrations/20261210180330_copy_exit_alerts/` (3 nullable columns, new table; additive);
`src/openapi/openapi.json` + `scripts/gen-openapi.ts` (summary); messages in 6 locales.
Tests: `tests/unit/copy-exits.test.ts` (3), `tests/integration/vault-exits.db.test.ts` (4: take-profit once with the
sell link, stop-loss with the 5-minute pause, off / not held, PATCH ranges + 404 + audit). Mutation check: removing
the once-only rule, the 5-minute pause or the "both off" guard makes a test fail. Removing the "nothing held" guard
does not, because a zero holding has zero cost and `exitAlert` already ignores it.

### Stage A done; production executor on for Devnet (2026-12-10)

- The owner set `COPY_AUTOMATION_NETWORKS=devnet` and `SWIG_EXECUTOR_KEY`; `/api/status` shows the executor as
  operational. `SWIG_EXECUTOR_KEY` now also accepts the base58 form wallets export, and `/api/status` reports a key
  that does not parse as "down" instead of hiding the check.
- Live evidence on Devnet (`docs/EVIDENCE.md`): one buy skipped by the price-impact screen, one buy copied, one sell
  copied with the same share. Take-profit / stop-loss alerts are covered by tests only; **not yet run live**.
- Found in the owner test and fixed: turning the bot on while the wallet extension was on another account silently
  moved the account's single vault automation to that account's vault, and the card showed "running" for a vault the
  bot did not trade. The card now shows which wallet the bot runs for, does not show "running" for another wallet's
  vault, and asks before moving it (`src/lib/copy-trade/vault-owner.ts`, `tests/unit/vault-elsewhere.test.ts`).
- Next: stage C (program changes), only with the owner's approval.

### Code review of stages A1–A3 (2026-12-11)

A review of everything since `141f1c7` found 5 issues and 4 minor ones. All are fixed:

- **Webhook run cut off by Workers.** `waitUntil` keeps a run alive only about 30 s after the reply. A webhook run now
  starts no new automation after 15 s (`SCOPED_RUN_BUDGET_MS`), and every run first turns claims left PENDING for
  10 minutes into SKIPPED "interrupted". SKIPPED, not FAILED: this releases the daily cap and does not count towards
  the failure stop. If such a transaction did land, the on-chain limits and the per-signal receipt applied to it.
- **The cron could lose a minute to a webhook run.** A full run now waits up to 30 s for the lease (6 × 5 s); a webhook
  run that finds the network busy stops, because the cron covers its leaders.
- **Webhook runs could not see the trade that fired them.** Leader history is now read at `confirmed` (the RPC
  default is finalized, 10–15 s later).
- **Lease timing.** It used the run's start time for every network, so a second network's lease could expire early.
  It now always uses the real clock.
- **Block-list.** Blocking an address again on another network was refused (409). It now widens the row to all
  networks, with audit `admin.copyBlock.widened`. Removing a row twice gives 404, not 500.
- Minor: the held-positions count reads the newest 100 mints; the webhook stops reading a body at 1 MB even without
  Content-Length; the "trade failed" notification no longer mentions a vault (Swig users have none).

Tests: `tests/unit/copy-lease-retry.test.ts` (3), and additions to `tests/integration/copy-hook.db.test.ts` and
`tests/integration/copy-blocks.db.test.ts`. Mutation check: undoing the cron wait, the stale-claim cleanup, the body
cap or the widening makes a test fail.

### Stage C: program changes (2026-12-11, owner approved; Devnet only, NOT AUDITED)

Program `ozran-trading-vault` (same ID on Devnet, upgraded in place). Changes:

| Change | Instruction / account | Who signs | On-chain rule |
|---|---|---|---|
| OZRAN fee on automated trades | `set_fee`, `FeeConfig` PDA `["fee", config]` | config admin | `fee_bps` ≤ 100 (1 %); treasury not empty |
| Owner accepts the fee and sets the self-exit floor | `set_terms`, `Terms` PDA `["terms", vault]` | vault owner | `max_fee_bps` ≤ 100; `exit_floor_bps` ≤ 100 000 |
| Fee on buys | `execute_buy` (+ `terms`, `fee_config`, `treasury_wsol`) | executor | refused if config fee > owner's ceiling; swap **plus** fee ≤ `amount_in`; fee only to the WSOL account of the configured treasury |
| Fee on sells | `execute_sell` (same accounts) | executor | fee taken from the proceeds; `min_out` and the sell floor are checked **after** the fee |
| Take-profit / stop-loss sells | `execute_exit` | executor | only if the owner set `exit_floor_bps` > 0; the sale must return ≥ cost × floor (after the fee); all `execute_sell` rules apply (pause, expiry, freshness, replay receipt, daily sell count, fence) |
| Owner stops automation for one token | `close_position` | vault owner | closes the position record (rent back to whoever paid it); tokens stay in the vault, now never sold by automation |

What the server does (`src/lib/vault/executor.ts`):
- Reads the fee config and the owner's terms every run. No fee config, no terms, or a fee above what the owner
  accepted: the automation stops with a reason the owner can act on (no transaction is attempted).
- Buys: the swap gets `amount × 10000 / (10000 + fee)`, so swap plus fee always fit the owner's per-trade limit.
- Sells: `min_out` is lowered by the fee on the quoted minimum (the program checks it after the fee).
- Take-profit / stop-loss: when the owner turned automatic selling on **and** the floor they signed still matches the
  saved levels (stop-loss level if set, else take-profit level), the executor sells the whole position with
  `execute_exit` and notifies "sold". Otherwise, or when the exit is refused, it only notifies (as before). A refused
  exit releases its claim, so the next check (5 minutes later) may try again.
- The fee treasury's WSOL account is created idempotently in the trade transaction (paid by the executor, once).

What the page does (`src/components/trade/vault-automation.tsx`): shows the fee; turning on signs `set_terms` with
exactly the fee shown (a later rise stops automation until accepted again); a checkbox "sell automatically at these
levels" signs a new floor when the levels are saved; "Stop managing" signs `close_position`.

Upgrade note: existing vaults keep working after the upgrade only once their owner turns automation on again (one
signature: `set_terms`). Until then the executor stops them with "turn automation on again to accept the updated terms".

Tests:
- Rust (`programs/ozran-trading-vault`): `fees_and_exit_floor` (math), and in `tests/cpmm.rs` against the real Raydium
  CPMM binary: `fee_is_paid_from_the_budget_and_capped`, `fee_goes_only_to_the_configured_treasury`,
  `self_exits_need_owner_terms_and_respect_the_floor`, `owner_closes_a_position_record`. All 11 CPMM tests pass.
  Mutation check: removing the exit floor, the owner's fee ceiling, or the fee from the spend check makes a test fail.
- LiteSVM with the built SBF binary (`tests/integration/trading-vault.svm.test.ts`, `VAULT_SO=…` before the upgrade):
  terms required, fee ceiling, fee amounts to the treasury, self-exit off / floor not met / allowed, fee thief refused,
  close position. It fails against the old deployed binary, as expected.
- `tests/unit/vault-plan.test.ts` (account order, encoding, swap budget, exit floor) and
  `tests/integration/vault-exits.db.test.ts` (stop reasons; automatic exit sells and says so; stale floor or refused
  exit only notifies).

Not done in stage C:
- **Jupiter route (item 9).** Jupiter has no Devnet deployment, so it cannot be tested live there. The swap programs of
  a config are fixed at creation: a Mainnet config would be created with Jupiter, and the existing fence and
  after-swap checks apply unchanged. A Mainnet-fork test of Jupiter routes is still to be written before any audit.
- Self-exits count as sells: they need sells turned on in the limits (and use the daily sell count). With buys only,
  take-profit / stop-loss stay notifications.
- Trailing stop: not implemented.
- `Terms` is not closed with the vault (a few thousand lamports of rent stay; recreating the vault reuses it).
