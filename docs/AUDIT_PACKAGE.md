# Independent security audit package

Prepared 2026-12-10, brought up to date 2026-12-27, for an external auditor. Nothing in OZRAN has been independently audited yet.

## 1. Scope

| Component | Path | Size | Priority |
|---|---|---|---|
| Launchpad program (Anchor 0.32.1) | `programs/ozran-launchpad` | about 2,370 lines of Rust: fixed-price sale (`lib.rs`, `math.rs`), bonding curve and migration to Raydium CPMM (`curve.rs`, `curve_math.rs`), token locks and vesting (`locker.rs`) | Required before real-money sales |
| Trading vault program (Anchor 0.32.1) | `programs/ozran-trading-vault` | about 1,110 lines of Rust (stage C added the fee, owner terms, `execute_exit` and `close_position`; see `docs/COPY_BOT_UPGRADE_PLAN.md`) | Required before Mainnet automation |
| Copy-trading / vault executor (server) | `src/lib/swig/`, `src/lib/vault/`, cron routes | TypeScript | Required before Mainnet automation |
| Transaction building and verification | `src/lib/solana/`, `src/lib/trade/`, `src/lib/client/verify-server-tx.ts`, `src/app/api/trade/*`, `src/app/api/tokens/*` | TypeScript | Recommended |
| Auth, sessions, admin, fees | `src/lib/server/`, `src/app/api/auth/*`, `src/app/api/admin/*` | TypeScript | Recommended |

**Commit to audit:** branch `program-audit-candidate`, commit `59697a4`. Tag it (for example `audit-1`) when the work
starts. It differs from the program that runs on Devnet, and from the branch the site is built from, in one rule and the
packages:

- `create_curve` accepts only the fixed `PLATFORM_TREASURY` as the receiver of the platform fee (LP-2), error `WrongTreasury`;
- updated entries in `Cargo.lock`.

Reproducible build of this commit, 2026-12-27, run [52140157533](https://github.com/shahrozrzm/OZRAN/actions/runs/52140157533)
(`solana-verify`, toolchain pinned in `Cargo.toml`). An auditor who builds the commit the same way gets the same hashes:

| Program | Hash of the build of `59697a4` | On Devnet (section 3) |
|---|---|---|
| `ozran_launchpad` | `d010732e87a29513add92a8caa64f60a6890575b05fdc99e5327f43fd98dba36` | Differs, as expected: LP-2 and packages |
| `ozran_trading_vault` | `290c1347cec07dccb53d438f5a4a63456cb3f86b596423a68a466fbf010b9503` | Differs; the only change listed above that touches it is the packages |

The address in `PLATFORM_TREASURY` is the test treasury of Devnet. It has to be replaced by the multisig vault before a Mainnet
build, so the hash of the audited commit and the hash of the Mainnet build will differ by that one constant: the auditor should
be asked to confirm the final commit too. This commit is not deployed anywhere.

## 2. Architecture (short)

- **Web app:** Next.js on Cloudflare Workers, with Postgres (Neon) reached through Hyperdrive.
- **Non-custodial:**
  - the server never holds user keys;
  - the browser builds or receives unsigned transactions, and the user signs them in their wallet;
  - the server verifies the confirmed transaction on chain before recording anything.
- **Fees:**
  - transferred in the same transaction to a configured treasury;
  - recorded only after on-chain verification (`FeeReceipt`, unique per signature).
- **Launchpad:**
  - one sale PDA per project, holding token and quote vaults;
  - contribute, finalize, claim, refund, cancel, sweep, pause (guardian only), close.
- **Bonding curve** (same program):
  - one curve PDA per mint, which must have no mint or freeze authority; terms are fixed when it is made;
  - `create_curve`, `curve_buy`, `curve_sell`, then `migrate` to a Raydium CPMM pool, callable by anyone once the threshold is met;
  - LP tokens are burned or locked by the terms, `withdraw_lp` only after the lock ends.
- **Locks and vesting** (same program): `create_lock`, `claim_lock`; no instruction to cancel a lock or take it back.
- **Trading vault:**
  - each user's vault is a PDA they own;
  - a delegated executor may only buy or sell within an on-chain policy (caps, allow-list, expiry, a per-signal receipt against replay);
  - the owner can always withdraw;
  - the config admin can pause everything or revoke a vault.

Detailed design: `docs/ARCHITECTURE.md`, `docs/TRADING_VAULT_DESIGN.md`, `docs/BONDING_CURVE_SPEC.md`,
`docs/LIQUIDITY_LOCK_AND_VESTING.md`, `programs/README.md`.

## 3. Deployments

| Program | Devnet ID | Upgrade authority | Hash (verified build MATCH) |
|---|---|---|---|
| Launchpad (with curve and locks; without LP-2) | `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3` | `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK` | `92611573cab31b8e36ba0ebb464f8148e3b3c41610ec664b748dd39aabc260f5` (2026-12-16, source `341c2a4`, run [49815392924](https://github.com/shahrozrzm/OZRAN/actions/runs/49815392924); read from the chain again on 2026-12-27) |
| Trading vault | `5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg` | `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK` | `56bdf9fe…ea0f74a4` (stage C upgrade 2026-12-11, run [48810465167](https://github.com/shahrozrzm/OZRAN/actions/runs/48810465167); was `0551b1f5…71862f48`) |

Neither program is on Mainnet. The hash of each program equals its verified build in the run named. An older run of both:
[48495608583](https://github.com/shahrozrzm/OZRAN/actions/runs/48495608583).

## 4. Threat model

| Attacker | Goal | Main defences | Where tested |
|---|---|---|---|
| Malicious contributor | Take more tokens or refund than owed; double-claim | Per-contribution PDA; checked math; claim/refund flags | `programs/ozran-launchpad/tests` (20 program tests; 1,542 account substitutions) |
| Malicious creator | Withdraw raised funds early; rug | Funds go only to the fixed treasury, after finalize; `sweep` moves only surplus | Same, plus Devnet attack checks (run 48502884950) |
| Malicious curve creator | Name another fee receiver, keep a mint authority, block the migration | Fixed treasury (audit commit only), authorities checked, undeliverable fees kept in the vault, migration open to anyone | `tests/curve.rs`, `tests/curve_props.rs` |
| Curve trader | Buy or sell at a wrong price by rounding, take more SOL than the curve holds | Checked integer math, rounding against the trader, minimum out | `src/curve_math.rs`, `tests/curve_props.rs`, `tests/vectors.rs` |
| Lock creator or beneficiary | Take locked tokens early | Schedule fixed at creation, claims limited to what is vested | `src/locker.rs`, `tests/curve.rs` |
| Guardian | Steal funds | Guardian can only pause contributions | Program tests |
| Compromised executor key | Drain vaults | Policy caps, mint allow-list, expiry, per-signal receipt, slippage floor; owner withdraw never blocked; admin pause/revoke; fee only to the configured treasury and never above the owner's accepted ceiling (≤ 1 %); self-exits only above the owner's signed floor | `tests/integration/trading-vault.svm.test.ts`, vault program tests, Devnet executor run (15/15) |
| Web attacker | Session theft, CSRF, IDOR, XSS, SSRF | httpOnly cookies, same-origin check, per-route authz, escaping, strict-public fetch | API probe 149 PASS, admin matrix 48/48 (`qa-audit/2026-12-10/round4/`) |
| Replay | Re-use a signed login, receipt or signal | Single-use nonce, unique signature keys, on-chain receipts | Probes AUTH-03, DB tests |
| Malicious admin / stolen admin wallet | Redirect fees | Fee caps (1 % swaps, 10 SOL creation), audit log, treasury lock to GitHub-set addresses | Lock tested; single admin key remains (H-2) |
| Upgrade-key theft | Replace program code | — | **Known risk H-3** (Squads plan in `docs/MAINNET_DEPLOYMENT.md` §3a) |

## 5. Known risks and open issues

See `docs/MAINNET_READINESS_REPORT.md` §2 (H-1…H-4, M-1…M-7, L-1…L-6) and the launchpad issue list L1–L9 in
`docs/PRODUCTION_PLAN.md`. Notable for the auditor:

- `renounce_guardian` was added on 2026-12-10 (L-2); please include it in scope;
- Rust advisories are present in test tooling only (L-1);
- pool-trade fees are client-built, so they can be bypassed (accepted);
- Hyperdrive caching was on until 2026-12-10 (M-1); it is now turned off on every deploy.

## 6. How to run the tests

```
npm ci && npx vitest run                                     # needs Postgres; see docs/DEPLOYMENT.md
cargo test -p ozran-launchpad && cargo test -p ozran-trading-vault
```

Evidence register: `docs/EVIDENCE.md`. QA history: `docs/QA_FULL_AUDIT_REPORT.md`.
