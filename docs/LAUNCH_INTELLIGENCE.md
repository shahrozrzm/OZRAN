# Launch wizard and Launch Intelligence

Status: **Implemented · Unit tested · e2e tested (UI) · Devnet check in `devnet-evidence.yml` part `wizard`**. No Mainnet use (the launchpad Mainnet gate is off).

## 1. Wizard

`src/components/launchpad/curves/curve-create.tsx`, page `/app/launchpad/curves/new`.

| Step | Content |
|---|---|
| 1 Start | template, Beginner / Advanced mode, wallet connection |
| 2 Token | mint address; checks: mint authority revoked, freeze authority revoked, classic SPL, wallet holds a balance. Next is disabled until all pass. |
| 3 Curve | share of the balance sold, graduation target, virtual SOL, sell-through, migration reserve, creator fee |
| 4 Protection | start delay, protection window and budget, max buy, max wallet, **max sell (new)**, no-sell window, one buy per slot |
| 5 Liquidity | LP burn or time lock (Raydium CPMM is the only destination) |
| 6 Review | allocation, fees, simulated costs, Launch Intelligence, risk notice, acceptance, sign |

- Every step can be revisited; answers are kept.
- Answers are saved in `localStorage` (`ozran.launchWizard.v1`). Only form values, the mint address, the template, the mode and the step are stored; `parseSavedWizard` discards anything malformed. The saved state is cleared after a confirmed launch or "Start over".
- Beginner mode hides advanced fields but lists their values read-only on the same step, so no value is hidden.
- The launch button needs: valid program arguments, enough balance, a passing mint check, the acceptance box, no emergency pause, **and a successful simulation of the current settings**.
- After signing, success is shown only after `confirmOrThrow` (confirmed status). The result card links to the transaction and the curve, and offers the locker for tokens the creator kept.

## 2. Templates

`src/lib/launchpad/launch-plan.ts` → `TEMPLATES`. A template only replaces form values. The wizard reports how many values changed. `tests/unit/launch-plan.test.ts` checks that every template passes `validateCurveArgs` and fits the balance.

Migration needs about two thirds of the curve amount again (measured: 50 % of the balance on the curve deposits about 83 % of it). No template puts more than 60 % on the curve.

## 3. Cost estimate

`src/lib/launchpad/launch-cost.ts` → `estimateCost`.

- **Network fee:** `getFeeForMessage` for the exact message.
- **Rent:** lamports the simulation leaves in each account the transaction creates or funds (curve, token vault, SOL vault, creator token account), minus what they held before.
- **Simulation result:** a failure is shown with the program logs and blocks the launch button.
- **Not included:** priority fees a wallet may add. The UI says it is an estimate.

The `wizard` part of `scripts/curve-devnet-e2e.ts` compares the estimate with the SOL the creator actually spent on a real Devnet create.

## 4. Launch Intelligence

`src/lib/launchpad/launch-intel.ts` → `analyzeLaunch`. Rules only; **no score**.

| Rule id | Level | Data source |
|---|---|---|
| mintAuthority / freezeAuthority / token2022 | risk | mint account |
| creatorRetained (share kept outside the curve) | risk > 20 %, caution > 5 %, else info | wallet balance |
| smallCurveShare (< 30 % of supply on the curve) | caution | settings |
| heldElsewhere (supply outside the creator wallet) | caution > 10 %, else info | mint supply vs wallet |
| largeHolder (largest non-creator account > 10 %) | caution | `getTokenLargestAccounts` + owners |
| noProtection | risk | settings |
| windowWithoutBudget | caution | settings |
| walletCap / oneBuyPerSlot | good | settings |
| instantStart (no delay and no window) | caution | settings |
| noSellWindow / sellCap | caution | settings |
| fees | caution if creator fee > 0.5 %, else info | settings |
| lpBurned | good | settings |
| lpLocked | caution < 90 days, else info | settings |
| thinPool (< 2 SOL) | caution | settings |
| priceMultiple / burnAtGraduation | info | program maths |

- A failed holder lookup is listed as **not checked**. Missing data is never a pass.
- Per-wallet limits can be avoided with many wallets. The UI says so.
- Nothing says a launch is safe or will succeed. This is not an audit.

User-facing methodology: `/docs/launch-intelligence` (7 locales).
