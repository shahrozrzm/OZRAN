# On-chain programs

## `ozran-launchpad` — escrowed token sales

> **Status: written, tested and deployed on Devnet. Not audited.** Mainnet sales stay closed in the app
> (`LAUNCHPAD_MAINNET` is false) until an independent security audit is done.
>
> **Going to Mainnet:** after the audit, add the `LAUNCHPAD_MAINNET_DEPLOYER_KEYPAIR` secret (a new wallet with ~4 SOL),
> run the **Launchpad program (Mainnet)** workflow (it asks you to type `DEPLOY TO MAINNET` and can hand the upgrade
> authority to a Squads multisig), then set the repository variable `LAUNCHPAD_MAINNET=true` and redeploy the site.
> The program ID is the same on both networks.

A fixed-price sale with escrow. Everything a contributor pays sits in a vault owned by the sale's PDA.
There is no admin key, no fee and no instruction that sends funds anywhere other than the places listed below.
A sale may name an optional **guardian** whose only power is pausing new contributions. The guardian can renounce the role.

| Instruction | Who | What it does |
|---|---|---|
| `initialize_sale` | creator | Validates parameters and moves `hard_cap × rate` sale tokens into the token vault. Fixes the treasury wallet for good. |
| `contribute` | anyone | Between `start_ts` and `end_ts`: enforces minimum, per-wallet maximum and hard cap; moves quote tokens into the quote vault. |
| `finalize` | anyone | After the end (or once sold out) **and** at or above the soft cap: raised funds go to the treasury's associated token account, unsold tokens go back to the creator. |
| `claim` | contributor | After finalisation: sends the vested, unclaimed part of the contributor's tokens. |
| `refund` | contributor | If the soft cap was missed or the sale was cancelled: returns the full contribution, once. |
| `cancel` | creator | Before the end, before finalisation, and **only while the soft cap has not been reached**. Contributors can then refund. |
| `reclaim_deposit` | creator | After a failed or cancelled sale: returns the token deposit, once. Emits `DepositReclaimed`. |
| `set_paused` | guardian | Pauses or resumes `contribute` only. Refunds, claims, finalisation and cancellation are unaffected; the guardian cannot move funds. Sales without a guardian can never be paused. |
| `renounce_guardian` | guardian | Gives up the guardian role for good; nobody can pause the sale afterwards. Refused while the sale is paused (`RenounceWhilePaused`), so a sale can never be left stuck. |
| `sweep` | anyone | After finalisation or failure: sends only **surplus** (rounding dust, tokens sent to a vault by mistake) — sale tokens above `total_entitled − total_claimed` to the creator's associated account, quote above unrefunded contributions to the fixed treasury. |
| `close_contribution` | contributor | After a refund, or once the whole entitlement is claimed: closes the record and returns its rent. |

The sale tracks `total_entitled` (Σ per-contributor `tokens_for`), `total_claimed` and `total_refunded`, so what is
owed is always known on-chain and `sweep` can never take it.

**Layout change.** These fields were appended to `Sale` after the first devnet deployment. Sales created by the first
version cannot be read by the current program or app (the app shows them as missing); they were devnet tests only.

**Price** is a rational rate: `tokens = floor(quote × rate_num / rate_den)` in base units. Rounding is always down and
per contributor, so the vault can never owe more than it holds (proved in `math.rs` and checked by the tests).

**Vesting**: `tge_bps` unlocks at finalisation; the rest unlocks linearly over `vesting_seconds` after `cliff_seconds`.
Limits: sale ≤ 90 days, cliff + vesting ≤ 4 years, and some unlock must eventually happen. `start_ts` may be at most
10 minutes in the past when the sale is created (clock skew).

**Safety choices**
- The sale token must have **no freeze authority**: otherwise the creator could freeze the vault and block claims.
  (The quote mint may have one, e.g. USDC; that risk sits with the stablecoin issuer.)
- Payouts go to **associated token accounts** created on demand, so nobody can block `finalize` by closing a destination.
- The treasury can be any wallet or PDA, including a Squads vault (recommended).
- Only the classic SPL Token program is supported for both mints (no Token-2022 transfer fees or hooks).
- Program ID `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3`. Its keypair is **not** in the repository. To use your own,
  run `anchor keys sync` (updates `declare_id!` and `Anchor.toml`).

## Tests

```bash
cargo test -p ozran-launchpad
```

- `src/math.rs`: unit tests for price, rounding, limits and vesting.
- `tests/sale.rs`: full flows against the real SPL Token and Associated Token programs in `solana-program-test`
  (success with vesting, failed sale with refunds and deposit return, cancellation, sell-out, invalid and malicious inputs),
  each rejection checked against its exact error code. Adversarial cases: cancel after the soft cap, pause by non-guardians,
  pausing a sale without a guardian, refunds while paused, sweep redirected to another creator or treasury, sweep after
  failure leaving unrefunded funds intact, closing someone else's record, claiming with a closed record.
- Property tests (deterministic LCG, no extra crates): `math.rs` runs 2,000 random rate/limit/contribution sequences and
  checks Σ entitlements ≤ floor(raised × rate) ≤ deposit and that incremental tracking equals the recomputed total;
  `tests/sale.rs::randomized_accounting_invariant` checks the vault covers `total_entitled` after every on-chain
  contribution and pays out exactly after full vesting.
- `tests/layout.rs` prints byte fixtures that `tests/unit/launchpad-program.test.ts` checks the app's encoder/decoder against.

The program runs natively on the host in these tests. Anchor 0.32 sends CPIs through `solana-invoke`, which has no host
path, so `vendor/solana-invoke` is a copy of version 0.4.0 that forwards host CPIs to the program-test stubs. The on-chain
(`target_os = "solana"`) code of that crate is unchanged.

## Build and deploy (devnet)

Requires the Solana/Agave CLI (`cargo-build-sbf`) and Anchor CLI 0.32.1:

```bash
anchor build                       # produces target/deploy/ozran_launchpad.so and the IDL
anchor deploy --provider.cluster devnet
```

Before mainnet: independent audit, `solana-verify` reproducible build, upgrade authority moved to a Squads multisig (or
made immutable), and a review of the parameter limits above.

## `ozran-trading-vault` — automated copy trading with on-chain limits (Phase 5b)

> **Status: deployed on Devnet only, at `5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg` (copy-bot stage C upgrade, run
> [48810465167](https://github.com/shahrozrzm/OZRAN/actions/runs/48810465167); on-chain hash `56bdf9fe…ea0f74a4` equals the
> verifiable build, re-read from Devnet on 2026-12-12). Host tests run against the real Raydium CPMM binary.
> Not on Mainnet (`getAccountInfo` returns null), not audited, upgrade authority is still a single Devnet key.
> Mainnet automation is refused in code (`MAINNET_AUTOMATION_ALLOWED = false`).**

One vault per user (PDA `["vault", config, owner]`). Tokens sit in the vault's associated token accounts.

| Instruction | Who | What it does |
|---|---|---|
| `init_config(swap_programs, wsol_mint)` | anyone (becomes admin) | Config PDA `["config", admin]`. The swap programs are fixed for good and may not be System, SPL Token, Token-2022, ATA or this program. |
| `admin_set_paused_all`, `admin_revoke` | config admin | Stop-only powers. No admin instruction moves funds. |
| `create_vault` | owner | Empty vault bound to one config; automation off. |
| `set_policy` | owner | Caps (buy ≤ 5 SOL/day), sell count, optional sell floor, mint rules, expiry ≤ 30 days. |
| `set_executor` | owner | Authorise one key; `default` = off. Not the owner, not the vault, not a revoked key. |
| `set_paused` | owner | Pause or resume this vault. |
| `withdraw(amount)` | owner | Vault ATA → the owner's own ATA only. Ignores pause, expiry, revocation and `paused_all`: never blocked. |
| `close_token_account`, `close_vault` | owner | Return rent; the vault needs no open positions. |
| `execute_buy(signal, signal_ts, amount_in, min_out, route_data)` | executor | WSOL → token through a config swap program (CPI, vault PDA signs). Before: executor and not revoked, not paused, not expired, signal ≤ 120 s old, receipt `["exec", vault, signal]` created (replay guard), per-trade and daily caps, classic SPL mint passing the mint rules, no vault token account in the route other than the two swapped. After: WSOL spent ≤ `amount_in`, tokens received ≥ `min_out`, both accounts still the vault's with no delegate or close authority. Records the position `["pos", vault, mint]`. |
| `close_receipt` | anyone | After 2 days; rent back to the payer. |

| `execute_sell(signal, signal_ts, share_bps, min_out, route_data)` | executor | Token → WSOL. Same pre and post checks as a buy, plus: sells on and today's sell count not used up; sells `share_bps` of the automated **position only** (never tokens the owner deposited by hand); proceeds ≥ `min_out` and ≥ the owner's optional sell floor (share of the sold part's cost). A full exit closes the position and returns its rent to whoever paid it. | Tests: `cargo test -p ozran-trading-vault`.

## Audit candidate (branch `program-audit-candidate`, not deployed anywhere)

What differs from the program on Devnet, prepared 2026-12-27 for the version that goes to the external audit:

- **LP-2:** `create_curve` accepts only `PLATFORM_TREASURY` (a constant in `curve.rs`) as the address of the platform fee, otherwise
  `WrongTreasury` (7026). Before, whoever created a curve chose it. Curves that exist keep their address and stay tradable.
- **Before a Mainnet build** the constant must be replaced with the address of the multisig vault, in `curve.rs` and in
  `src/lib/launchpad/curve.ts` (a unit test keeps the two equal). Changing it later needs a program upgrade.
- **Left for the owner and the auditor:** the creator still chooses the *rate* of the platform fee, from 0 to 1 %. With their own client
  they can choose 0. No user funds are at risk; fixing the rate in the program is a business decision.
- **L-1:** the withdrawn versions of `serde` are replaced. 18 notices about unmaintained or unsound packages stay; they come with
  Solana 2.3 and its test tools.
- The app code of this branch works only with this program. Do not merge it into the site before the program is upgraded.
- Tests: `cargo test --workspace`, 92 passed. The on-chain build (`solana-verify`) of this branch was not made.
