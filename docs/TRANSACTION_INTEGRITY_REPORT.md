# Transaction integrity report — 2026-12-12

Two rules were checked across the code:

1. **A failed or unconfirmed transaction is never shown as a completed one.**
2. **No unauthorized withdrawal and no silent change of a fund destination.**

This is an internal review, not an independent audit.

## 1. Client confirmation handling

Every place in `src/components` that sends a transaction was read. Helpers in `src/lib/client/send-tx.ts`:

| Helper | Behaviour |
|---|---|
| `sendWithWallet` | Simulates first; a failing simulation never reaches the wallet |
| `waitForConfirmation` | `true` when confirmed/finalized; throws `TX_FAILED` (on-chain error) or `TX_EXPIRED` (blockhash expired); returns `false` on a 90 s timeout |
| `confirmOrThrow` (new, `6732765`) | Same, but the timeout throws `TX_UNCONFIRMED` |

### Finding T-1 (High, fixed `6732765`)

Ten call sites ignored the `false` from `waitForConfirmation` and showed success. Affected flows and what the user saw:

| Flow | Component | Shown before the fix on a 90 s timeout |
|---|---|---|
| Curve buy / sell | `curves/trade-panel.tsx` | "Bought" / "Sold" |
| Curve create | `curves/curve-create.tsx` | Curve created, navigated to it |
| Migrate / withdraw LP | `curves/curve-detail.tsx` | Done |
| Lock create / claim | `curves/lock-manager.tsx` | Lock created / claimed |
| Vault automation enable | `trade/vault-automation.tsx` | Enabled |
| Copy automation delegate | `trade/copy-automation.tsx` | Enabled |
| Vault vote / proposal | `vaults/vault-detail.tsx` | Vote / proposal recorded |

Now each shows "Sent, but not confirmed yet. It may still go through or expire — check the explorer before trying again." (translated into all 6 locales). Funds were never at risk: the chain state is what counts. The bug was the **display**, which could lead a user to act on a wrong belief, for example buying twice.

**Regression guard.** `tests/unit/send-tx-errors.test.ts` fails if any component awaits `waitForConfirmation` and discards the result. The only allowed exceptions are three flows where the server confirms on chain before recording anything:

| Exception | Server-side check |
|---|---|
| `token-manager.tsx` | `api/tokens/[id]/actions` checks `meta.err` and reads the resulting state |
| `create-wizard.tsx` | `api/tokens/creations/[id]/submit` verifies the mint on chain |
| `onchain-sale.tsx` | Sale contributions are read from the program account |

### Server-side recording

| Route | Check |
|---|---|
| `api/trade/record` | Fetches the parsed transaction; refuses failed transactions, other wallets' transactions and unsupported programs; derives amounts and fee from the chain, not the client; unique signature (idempotent) |
| `api/tokens/creations/[id]/submit`, `api/tokens/[id]/actions` | Verify `meta.err == null` and the resulting mint/authority state |
| `api/launchpad/curves/[address]/sync`, `…/migrate` | Read the curve account from chain; signature format checked first (B-3) |
| Fee receipts | Issued only for a confirmed transfer to an allowed treasury; one receipt per signature (`trade-record-pool.db.test.ts`) |

## 2. Fund destinations and withdrawals

| Control | Where | Status |
|---|---|---|
| Server fee rows can point only to `PLATFORM_FEE_TREASURY` or `FEE_TREASURY_ALLOWLIST` (GitHub variables, not editable in the admin UI) | `api/admin/fees`, R-1 | Holds |
| Fee changes are audit-logged (hash-chained log) | `audit-log` | Holds |
| Only a Super Admin can create Super Admins or grant role management (otherwise a staff member could escalate and then change settings) | S-1, `d13c370` | **Fixed** |
| Launchpad sale: refunds and claims go to the contributor; the raise goes to the creator only after success; there is no admin withdrawal | program + `sale.rs` tests (21) | Holds |
| Bonding curve: fees go to the creator and to the `platform_treasury` stored at creation; reserve stays in the curve vault until migration | program + `curve.rs` and `curve_props.rs` | Holds; see LP-2 |
| Locks / vesting: release only to the recorded beneficiary, only after the unlock time / per the schedule | `curve.rs` `locked_lp_is_released_only_to_the_creator_after_the_lock` | Holds |
| Trading vault: withdrawal only by the vault owner; the delegate can trade only within its limits and cannot withdraw | `ozran-trading-vault` tests (cpmm 11, props 7, lib 8) | Holds |
| Guardian (launchpad): can pause, cannot move funds; can renounce (L-2) | program | Holds |
| Copy bot: non-custodial; no automatic signing with user keys | `COPY_BOT_UPGRADE_PLAN.md` | Holds |

### Platform-revenue items

| ID | Item | Options |
|---|---|---|
| **LP-2** (Low) | The bonding-curve program stores whatever `platform_treasury` the curve creator passes. A creator building their own transaction can send the platform share to another address. Users' funds are not at risk; this is platform revenue only. The UI shows a warning badge on such curves | **Decided 2026-12-12: options 2 + 3** (the owner left the choice to the developer). Hidden from listings, ranking and sponsored slots; the page keeps the warning and a note. Test: `curve-listing.db.test.ts` (4). Option 1 recommended for the audited program version |
| LP-3 (Low) | With an unfunded platform treasury, the platform share stays in the curve vault | Owner funds the Mainnet treasury (M-4) |
| L-6 (accepted) | Pool trades are built in the browser, so a user can skip the OZRAN swap fee | Revenue only |

## 3. Evidence

| Kind | Result |
|---|---|
| Unit and integration tests | `send-tx-errors` 7, `trade-record-pool.db` 8, `admin-roles.db` 4, `project-review.db` 8 |
| Program tests | `cargo test --workspace`: 83/83 passed on 2026-12-12 |
| Devnet | Last on-chain evidence on the current program build: runs [48988345609](https://github.com/shahrozrzm/OZRAN/actions/runs/48988345609) and [48989336235](https://github.com/shahrozrzm/OZRAN/actions/runs/48989336235) (`TEST_EVIDENCE.md`). The program was not changed in this task, so no new Devnet deploy was made |
| Mainnet | **No Mainnet transaction was made.** Production runs with Mainnet disabled (deploy log of `43aa965`) |
