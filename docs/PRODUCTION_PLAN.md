# OZRAN — production readiness assessment and plan

Status: **proposal, awaiting approval.** Nothing in this document has been implemented yet unless it says "verified".
Date of review: 2026-12-07. Branch: `claude/ozran-build`.

Evidence rules used here: "verified" means a transaction or simulation was observed on a real cluster, or a test
ran and passed in this review. Anything else is marked "not verified".

---

## 1. Current architecture assessment

| Layer | What it is | State |
|---|---|---|
| Web app | Next.js 16 / React 19 on Cloudflare Workers (OpenNext), 6 locales, PWA | Live at `ozran.nova-eb45ca.workers.dev` |
| API | Next route handlers, zod validation, rate limits, session auth (wallet sign-in) | Live |
| Database | PostgreSQL (Neon via Hyperdrive), Prisma 7, migrations applied on deploy | Live |
| RPC | Server proxy `/api/rpc/[network]` → Helius (key set 2026-12-06) | Live |
| Token creation | Browser builds SPL Token / Token-2022 instructions (`src/lib/solana/token-builder.ts`), wallet signs, server re-verifies on-chain (`verify-token.ts`) and records a `FeeReceipt` | Live on devnet and mainnet |
| Swap | Jupiter Swap v1 (`lite-api.jup.ag`); server injects the 0.3 % SOL-side fee as a separate transfer after simulation | Live on mainnet |
| Limit orders / DCA | Jupiter Trigger v1 and Recurring v1, server proxies the unsigned tx, wallet signs | Live on mainnet |
| Copy trading | Watches leader wallets, prepares orders; **every live order is signed by the user**; paper mode simulates | Live |
| Vaults | Squads v4 multisig create / propose / approve / execute (`src/lib/solana/squads.ts`) | Live |
| Launchpad | Custom Anchor program `ozran-launchpad` (`9Zi8…MW3`), escrowed fixed-price sale with vesting | Devnet only, not audited, mainnet disabled in the app |
| Custody | Non-custodial everywhere: no server-held user keys, no seed phrases, no auto-signing | By design |

### On-chain evidence gathered in this review

| Check | Result |
|---|---|
| Token-2022 + SPL creation, simulated on **devnet** with the real instruction builder (6 cases: basic, revoke-all + immutable, max-length name/URI, Unicode name) | **Verified (simulation):** all succeed; the final mint account size equals the funded size and is rent-exempt; treasury receives exactly 0.05 SOL |
| Devnet token creation with fee, real transaction | **Not verified.** Corrected 2026-12-07: the only creation in the treasury's devnet history (2026-12-04, SPL + Metaplex) was signed and paid by the treasury wallet itself, so no fee was charged (by design the treasury pays itself nothing). No fee-paying creation has been observed on any cluster |
| Devnet Token-2022 creation, real transaction | **Not verified:** none found in the treasury's history |
| Mainnet treasury `Er6D…n4o` | **0 transactions, 0 balance.** No mainnet token creation fee and no mainnet swap fee has ever been collected |
| Launchpad program on devnet | **Verified:** deployed, executable, upgradeable loader |
| Real mainnet swap / limit / DCA through OZRAN | **Not verified:** no transaction observed |
| Unit + SVM integration tests | **Verified:** 94 passed, 1 skipped (19 files, including 8 SVM integration tests). Launchpad `cargo test` was not run in this review (no Rust toolchain here); it runs in the launchpad workflows |

---

## 2. Prioritized issues

Severity: **P0** blocks production, **P1** must fix before scaling or real users, **P2** improvement.

### Product / app

| # | Sev | Issue | Evidence |
|---|---|---|---|
| A1 | P0 | No mainnet transaction has ever gone through OZRAN (creation, swap, limit, DCA). "Mainnet-ready" cannot be claimed yet | Treasury history is empty |
| A2 | P1 | The deploy workflow does not run lint, type-check, unit or e2e tests before shipping to production | `.github/workflows/deploy-cloudflare.yml` has no test step |
| A3 | P1 | The browser signs server-built swap / limit / DCA transactions without decoding them first. The wallet's own preview is the only check; a compromised server could add instructions | `swap-panel.tsx`, `dca-panel.tsx` sign the returned base64 directly |
| A4 | P1 | "Mint additional supply" does not exist; verification already tolerates a later supply increase | `token-manager.tsx` has revoke / metadata actions only |
| A5 | P2 | Token-2022: the metadata-pointer authority stays with the creator even when metadata is made immutable (cosmetic: the metadata itself cannot change) | `token-builder.ts` |
| A6 | P2 | Treasury has 0 SOL on mainnet, so swap fees under ~0.00089 SOL are skipped until it is funded (update 2026-12-25: ~0.00033 SOL, asked from the network) | Rent-exempt minimum |
| A7 | — | **Token-2022 sizing: no bug found.** Account is created at `getMintLen([MetadataPointer])` and funded for the metadata TLV, which the metadata `initialize` reallocates into. Simulations confirm. Objective 1 becomes "add a regression test", not a fix | Simulation table above |

### Launchpad program (`programs/ozran-launchpad`)

No path was found that lets anyone take another party's funds. The issues are about control, griefing and leftovers:

| # | Sev | Issue |
|---|---|---|
| L1 | P0 | **Upgrade authority** is a single deployer key. Whoever holds it can replace the program and drain every vault. Must move to a Squads multisig with a time lock (or be made immutable) before mainnet |
| L2 | P1 | Creator can `cancel` a sale that already passed its soft cap, or even sold out, at any time before `end_ts`. Funds are refundable, so no theft, but it lets a creator void a successful sale |
| L3 | P1 | No emergency pause. By design there is no admin. Option: an optional per-sale "guardian" that can pause **contributions only** and never move funds (decision needed) |
| L4 | P2 | Rounding dust and tokens donated to a vault after a successful sale stay locked forever (no sweep after the last claim) |
| L5 | P2 | `Contribution` and `Sale` accounts are never closed; rent is not recoverable |
| L6 | P2 | `start_ts` may be in the past at creation (only `end_ts > now` is checked) |
| L7 | P2 | `reclaim_deposit` emits no event; indexers cannot see it |
| L8 | P1 | No property / fuzz tests on the accounting invariant (Σ entitlements ≤ vault), no tests for donated balances, repeated claims across vesting, or account-substitution attempts |
| L9 | P0 | Not independently audited. Real-money sales stay disabled until it is |

### Copy trading / vaults

| # | Sev | Issue |
|---|---|---|
| C1 | — | Automated execution without per-trade signing **cannot be built safely on the current pieces**: an SPL `approve` delegate can send tokens anywhere, and a Squads v4 member with execute rights (threshold 1) has full control. Squads spending limits allow transfers to fixed destinations, not swaps |
| C2 | P1 | It therefore needs an on-chain policy layer (a new program, or an existing audited policy wallet) plus an executor service holding a limited hot key. Both are new attack surface that need their own audit and legal review |

---

## 3. Phased implementation plan

Each phase is a separate set of small commits, with tests run after each one. Phases 0–2 change no architecture.
**Phases 4 and 5 need your approval before any code is written.**

### Phase 0 — Safety net (no behaviour change)
- Gate production deploys on `tsc`, `eslint`, i18n check and unit + SVM integration tests (A2).
- Client-side transaction inspection before signing every server-built transaction (A3):
  - fee payer must be the user;
  - the only SOL transfer may be the disclosed fee, to the configured treasury, for the exact amount shown;
  - no `Approve` / `SetAuthority` / `CloseAccount` on the user's accounts;
  - programs must be on an allowlist (Jupiter, Token, ATA, System, Compute Budget).
- Adversarial unit tests for the inspector (extra transfer, wrong treasury, inflated fee, approve, unknown program).

### Phase 1 — Token creation: proof and "Mint additional supply"
- Regression tests that pin Token-2022 sizing and rent (A7), A5 option (also clear the metadata-pointer authority when immutable is chosen).
- A repeatable devnet script that creates real SPL and Token-2022 tokens with fee, then verifies them through the same server verifier. Needs a devnet wallet funded from the faucet; I can generate it, and no mainnet funds are involved.
- **Mint additional supply** (A4):
  - UI in token management; shown only when the on-chain mint authority is the connected wallet. Shows "authority revoked" otherwise.
  - Builder: idempotent ATA + `MintToChecked`, correct program for SPL / Token-2022, u64 overflow check against current supply.
  - Server: `POST /api/tokens/[id]/mint` records the signature; verification reads the chain (authority signed, supply increased by the exact amount), writes `Transaction` + audit log, rejects replays (unique signature).
  - Tests: unit (builder, overflow), SVM integration (mint succeeds with authority, fails without / after revoke), API adversarial (other user's token, replayed signature, wrong amount).

### Phase 2 — Trading verification
- Swap: unit tests for fee injection on buy / sell / token-to-token, ALT-heavy routes, size limit fallback; e2e for the disclosure row.
- Limit and DCA: tests for create / cancel / list and error passthrough; confirm cancellation returns funds via Jupiter's response.
- **Mainnet proof, done by you with small amounts** (I never sign or move funds): one swap SOL→USDC (~0.05 SOL), one limit order placed and cancelled, one DCA order (Jupiter minimum: 50 USDC per order, at least 2 orders) placed and cancelled. I then verify each signature on-chain and in the fee ledger and record the evidence in `docs/EVIDENCE.md`.

### Phase 3 — Launchpad program hardening (devnet only)
- Fix L2 (no cancel after soft cap), L4 (dust sweep to creator after the last claim window, or after all claims), L5 (close accounts after refund / full claim), L6, L7.
- L3 only if you choose the guardian-pause option.
- Tests: property tests for the accounting invariant (random contributions, rates, vesting), donated-balance tests, double claim / double refund, wrong-account substitution for every account in every instruction, time-boundary tests.
- Redeploy to devnet, run a full sale end to end with real devnet transactions, record signatures.
- Prepare the audit package (scope, invariants, threat model, test list). **Mainnet sales stay disabled.**

### Phase 4 — Design: limited-permission automated copy trading (design only, needs approval)
Proposed model, "trading vault":
- A per-user vault (PDA) the user funds and can **withdraw from at any time**; only the owner can withdraw.
- The owner grants an executor key a policy, stored on-chain:
  - allowed programs: Jupiter only;
  - allowed mints (or "verified list");
  - per-trade maximum and daily cap, enforced by the program;
  - maximum slippage versus an on-chain oracle (Pyth) for mints that have one;
  - expiry.
- The program checks vault balances before and after the swap CPI: only the input mint may go down (by at most the trade amount), and the output must land back in the vault (at least `min_out`). Nothing can be sent elsewhere.
- **Pause and revoke** are owner instructions that take effect in the next slot. Optionally an OZRAN-wide emergency pause that can only stop executions, never move funds.
- **Replay and duplicate execution:** each executed signal records a PDA keyed by the leader signature, so the same signal cannot run twice; a nonce prevents re-use of a prepared order.
- **Executor service:** a separate worker (not the web app), key in a secrets manager, rate-limited, monitoring and alerting. A compromised executor can at worst trade within the caps; it can never withdraw.
- Alternatives to compare in the design: an existing audited policy wallet (for example Swig, to be evaluated) versus a custom program; a custom program needs its own audit.
- Deliverable: `docs/TRADING_VAULT_DESIGN.md` with threat model, account layout, instruction list and test plan.

### Phase 5 — Build the trading vault (only after Phase 4 approval)
- Anchor program + SVM tests + adversarial tests, devnet deployment, executor service, UI (deposit, policy, pause, revoke, withdraw, activity log).
- Devnet-only until audited; mainnet behind a flag, with low default caps.

### Phase 6 — Mainnet procedure
- `docs/MAINNET_DEPLOYMENT.md`: checklist with owners, evidence required at each step and rollback. Covers:
  - audit sign-off;
  - `solana-verify` reproducible build;
  - upgrade authority to a Squads multisig with time lock;
  - program deploy through the existing guarded workflow;
  - feature flags;
  - small-amount smoke tests;
  - monitoring.
- Rehearse the whole procedure on devnet first. I do not run any mainnet deployment.

---

## 4. Effort estimate

Development time is focused working time for me in this repository. External costs are rough market ranges, not quotes.

| Phase | Development | Your part | External cost |
|---|---|---|---|
| 0 Safety net | 1–2 days | review | — |
| 1 Token creation + mint more | 2–3 days | fund a devnet wallet from the faucet if airdrops are rate-limited | — |
| 2 Trading verification | 1–2 days | 3 small mainnet tests (~0.1 SOL + ~100 USDC, recoverable except fees) | network fees |
| 3 Launchpad hardening | 4–6 days | decide on guardian pause; choose an auditor | audit ~3,000–15,000 USD, 2–6 weeks |
| 4 Trading vault design | 2–3 days | approve the design | — |
| 5 Trading vault build | 3–5 weeks | legal review of automated trading; choose an auditor | audit ~15,000–40,000 USD; executor hosting ~5–50 USD/month |
| 6 Mainnet procedure | 1–2 days | run the mainnet steps yourself | ~4 SOL program rent per program (mostly recoverable) |

Phases 0–3 and 6 together: about 2–3 weeks. Phase 5 is the largest piece and the only one that adds a hot key.

## 5. Decisions needed from you

1. Approve phases 0–3 to start (no architecture change).
2. Launchpad: may a creator cancel after the soft cap? (Recommended: no.) Add a guardian pause? (Recommended: contributions-only, optional per sale.)
3. Copy trading: proceed to the Phase 4 design document? Custom program, or evaluate an existing audited policy wallet first?

---

## 6. Progress log

### Phase 0 — Safety net (done, 2026-12-07)

**What changed**

| File | Change |
|---|---|
| `.github/workflows/deploy-cloudflare.yml` | New "Checks" step: migrations on the throwaway DB, `tsc`, `eslint`, i18n check, `vitest run`. It runs **before** the production migration and the deploy, so a failing check ships nothing. |
| `src/lib/solana/inspect-tx.ts` (new) | Pure rules for server-built transactions: fee payer, program allowlist, SOL transfers only to the user's own wrapped-SOL account or the disclosed fee (exact amount, once), no approve / transfer / authority / burn / foreign close, no System assign / allocate, priority fee cap (0.01 SOL); balance-delta and quote-slippage checks; exact instruction comparison. |
| `src/lib/client/verify-server-tx.ts` (new) | Browser glue: resolves lookup tables, runs the rules, simulates the exact bytes and compares the user's balance changes with what they confirmed. `verifySwapTx`, `verifyOrderTx`, `verifyCancelTx`, `verifyRebuilt`. |
| `src/lib/client/verify-vault-tx.ts` (new) | Rebuilds Squads create / propose / vote instructions in the browser and requires an exact match; execute must be exactly one Squads execute for the chosen proposal. |
| `src/components/trade/swap-panel.tsx`, `limit-panel.tsx`, `dca-panel.tsx`, `copy-trade.tsx`, `copy-bot.tsx`, `src/lib/client/copy-exec.ts` | Every server-built transaction is checked before the wallet is asked to sign. A refusal shows the reason and signs nothing. |
| `src/components/vaults/vault-list.tsx`, `vault-detail.tsx` | Same, for vault create / propose / approve / reject / execute. |
| `src/messages/*.json` | `trade.busy.checking`, `trade.txRejected`, `vaults.txRejected` in 6 languages. |
| `tests/unit/inspect-tx.test.ts` (new) | 22 adversarial tests: hidden transfer, undisclosed / inflated / duplicated fee, approve, token transfer, owner hand-over, foreign close, assign, allocate, foreign-owned account, unknown program, huge priority fee, output not delivered, over-spend, SOL drain on a token trade, loose slippage, exact-out, changed vault member / threshold / recipient / amount, vote on another proposal, extra instruction, other fee payer. |

**Evidence**
- Real mainnet Jupiter transactions (unsigned, simulation only, built for a public wallet that holds funds) on 2026-12-07:
  - honest swap SOL→USDC and USDC→SOL, limit orders in both directions and a DCA order all **passed**;
  - the same swaps with a hidden transfer, an inflated fee, or an output demand above what the route delivers were **rejected**;
  - a DCA order with its program not allowed was **rejected**.
- `tsc`, `eslint`, i18n: clean. Vitest: 116 passed, 1 skipped. Playwright: 145 passed.

**Limitations**
- Order cancellation (limit / DCA) is checked by structure and "nothing but fees leaves the wallet", but no real cancel transaction could be built in this review (it needs an existing order).
- The OZRAN fee treasury address comes from the same server as the transaction; the amount is bounded to the disclosed fee, but not the destination.
- Rent the Jupiter order programs open is allowed up to 0.02 SOL per order.
- The browser check relies on RPC simulation through OZRAN's RPC proxy; a compromised server that also controls the RPC answers could defeat the outcome check, but not the structure check, which is local.
- Devnet swaps are built in the browser (Raydium CPMM) and were already not server-built.

### Phase 1 — Token creation proof and "Mint additional supply" (code done 2026-12-07; devnet run pending funds)

**Finding fixed:** a Token-2022 token created with "immutable metadata" kept its **metadata-pointer authority**
with the creator. That authority can point the mint at a different metadata account, so the metadata was not
truly immutable. New tokens are created with no pointer authority when immutable is chosen; "Make immutable" in
token management removes both authorities; the server verifier and the on-chain state reader now treat a held
pointer authority (or a pointer to another account) as mutable.

**Token-2022 sizing:** no bug. Pinned by new integration tests (max-length and Unicode metadata: account data length
equals the funded size, rent-exempt).

**What changed**

| File | Change |
|---|---|
| `src/lib/solana/token-builder.ts` | Pointer authority none when immutable; `buildMakeImmutableInstructions` (update + pointer authority); `buildMintMoreInstructions` (idempotent ATA + `MintToChecked`, positive amount, u64 overflow guard); `U64_MAX`. |
| `src/lib/solana/verify-token.ts` | Token-2022: pointer must point to the mint; immutable requires no pointer authority. |
| `src/lib/server/token-onchain.ts` | `readMintState` returns `pointerAuthority`, `hasUpdateAuthority`; `isMutable` includes the pointer. |
| `src/lib/solana/mint-more.ts` (new) | Pure check of a mint-more transaction: exactly one mint instruction, this token, exact amount, authority among the user's wallets. |
| `src/app/api/tokens/[id]/actions/route.ts` | New `mint_more` action, recorded only after the chain shows the exact mint; any signature already recorded is refused (no replay or double counting). |
| `src/components/tokens/token-manager.tsx` | "Mint more" in the supply card, only while the connected wallet holds the mint authority on-chain; dilution warning, new-supply preview; "supply fixed" when revoked. Make-immutable sends the pointer revocation when needed. |
| `src/messages/*.json` | `tokens.mintMore.*`, `tokens.kinds.token_mint` (6 languages). |
| `tests/integration/token-builder.svm.test.ts` | Sizing, pointer authority, locking an older token, mint more for SPL and Token-2022, refusal for another signer and after revoke, wrong decimals, overflow. |
| `tests/unit/verify-token.test.ts`, `tests/unit/mint-more.test.ts` (new) | Pointer elsewhere / missing / re-pointable; mint-more adversarial cases (extra hidden mint, other token, wrong amount, foreign authority, fake program). |
| `scripts/devnet-evidence.mts` (new) | Devnet-only evidence run with the real builders; refuses any other cluster. |

**Evidence so far**
- LiteSVM with the real SPL Token, Token-2022 and Metaplex programs: all new tests pass.
- Devnet simulation (2026-12-07): 6 creation cases succeed with the exact 0.05 SOL fee (see section 1).
- Vitest 132 passed, 1 skipped; Playwright 145 passed.

**Devnet run done 2026-12-09:** `scripts/devnet-evidence.mts`, paid by the devnet deployer through the `Devnet evidence`
workflow. 25 checks PASS; the signatures are in `docs/EVIDENCE.md`. The mainnet proof (M5, M6) is still the owner's.

**Limitations**
- Mint more always mints to the creator's own account (no other recipient), by design.
- A creation submitted with the old builder in the minutes around this deploy, with immutable chosen on Token-2022, would now fail verification (its pointer authority is still held); the user can lock it from token management.

### Phase 2 — Trading verification (code done 2026-12-07; mainnet proof pending the owner's small tests)

**Findings fixed**
- **Version-1 transactions were silently skipped.** Mainnet now carries v1 transactions; every `getTransaction`
  asked for `maxSupportedTransactionVersion: 0`, which makes the RPC refuse them. Copy-trade signals and wallet scans
  dropped those trades without an error, and recording a user's own v1 transaction would have failed. All six calls
  now accept version 1 (checked: the RPC returns the same parsed shape).
- **The order execute endpoints would relay any signed transaction to Jupiter.** They now forward only transactions
  whose top-level programs are the base programs plus that endpoint's Jupiter order program.
- **Correction to section 1:** the 2026-12-04 devnet creation was paid by the treasury itself, so no fee was
  charged. No fee-paying creation has been observed on any cluster yet.

**What changed**

| File | Change |
|---|---|
| `src/app/api/trade/record/route.ts`, `src/app/api/vaults/[id]/proposals/route.ts`, `src/app/api/tokens/[id]/actions/route.ts`, `src/lib/solana/verify-token.ts`, `src/lib/solana/scan-wallet.ts`, `src/lib/copy-trade/signals.ts` | Accept version-1 transactions. |
| `src/lib/solana/inspect-tx.ts` | `topLevelPrograms` (static program ids of a signed message). |
| `src/app/api/trade/limit/execute/route.ts`, `src/app/api/trade/dca/execute/route.ts` | Relay guard. |
| `tests/unit/inject-fee.test.ts` (new) | Fee injection: exactly one appended transfer, route / blockhash / lookup tables unchanged, compute limit +1,000, foreign payer refused, missing lookup table fails closed, oversize falls back to no fee; treasury rent rule. |
| `tests/e2e/trade.spec.ts` | Order execute refuses unsigned transactions, foreign programs and the other order program; limit create / cancel validation. |
| `scripts/inspect-tx.mts` (new) | Read-only summary of any signature (status, programs, what the treasury received). |
| `docs/EVIDENCE.md` (new) | Evidence register: simulations, devnet and mainnet transactions, and the five mainnet tests M1–M5 for the owner. |

**Evidence:** Vitest 139 passed, 1 skipped; Playwright 148 passed. No mainnet trade through OZRAN yet: see
`docs/EVIDENCE.md`, tests M1–M5.

**Limitations**
- Jupiter's own minimums (DCA 50 USD per order, at least 2 orders) make M4 cost ~100 USDC of capital (returned on
  cancel, minus network fees).
- If Jupiter starts returning version-1 swap transactions, `@solana/web3.js` 1.x cannot decode them; the client check
  and the fee injection would then refuse the swap (fail closed) until the library is upgraded.

### Phase 3 — Launchpad program hardening (code done 2026-12-09; devnet redeploy via workflow)

Program changes (`programs/ozran-launchpad/src/`):

| Issue | Fix |
|---|---|
| L2 | `cancel` now also requires `total_raised < soft_cap` (`CancelAfterSoftCap`). |
| L3 | Optional per-sale `guardian` (`InitSaleArgs.guardian: Option<Pubkey>`). `set_paused` blocks `contribute` only (`ContributionsPaused`). Cannot move funds, cancel, or block refund/claim/finalize. No guardian = never pausable. |
| L4 | New fields `total_entitled`, `total_claimed`, `total_refunded`. New permissionless `sweep` moves only surplus: sale tokens above `total_entitled − total_claimed` to the creator's ATA; quote above `total_raised − total_refunded` (0 after finalize) to the treasury ATA. Before finalize/failure: `SweepUnavailable`. |
| L5 | New `close_contribution` after refund or full claim; rent back to the contributor. `Sale` accounts are still not closed (kept as the public record). |
| L6 | `start_ts ≥ now − 600 s`. |
| L7 | `DepositReclaimed` event; also `PauseChanged`, `Swept`, `ContributionClosed`. |
| L8 | Property tests in `math.rs`, randomized on-chain invariant test, 9 new adversarial program tests. |

New fields are appended at the end of `Sale`, so older fields keep their offsets, but sales created by the first version
are shorter and are no longer readable (devnet test sales only). `decodeSale` returns null for them instead of misreading.

App changes:
- `src/lib/launchpad/program.ts`: new discriminators, `guardian` in `buildInitializeSale`, decoded new fields, `SALE_SIZE`,
  `canCancel`, `sweepable`, `buildSetPaused`, `buildSweep`, `buildCloseContribution`; `claim`/`refund` mark the sale writable;
  `validateParams` enforces the start skew.
- `src/components/launchpad/onchain-sale.tsx`: optional guardian field when creating; paused badge and notice (contribute
  hidden while paused); pause/resume for the guardian; cancel hidden once the soft cap is reached (with an explanation);
  "sweep surplus" for creator or treasury when there is any; "close my record" when settled.
- Messages: `launchpad.sale.*` new keys in all 6 locales.

Tests (all run 2026-12-09): `cargo test -p ozran-launchpad` 8 unit + 15 program + layout passed;
`tests/unit/launchpad-program.test.ts` 8 passed (new fixtures); full Vitest 142 passed, 1 skipped; tsc, eslint (1 pre-existing
warning), i18n clean.

Devnet: the program is redeployed, and a full sale lifecycle ran end to end on 2026-12-09 (18 checks PASS, signatures in
`docs/EVIDENCE.md`). **L1 (upgrade authority) and L9 (independent
audit) are still open; mainnet sales stay disabled.**

### Phase 4 — Trading vault design (written 2026-12-09; waiting for approval)

`docs/TRADING_VAULT_DESIGN.md` explains why the existing pieces cannot give safe unattended execution (C1). It then
compares a custom program with existing policy wallets and gives the custom program's accounts, instructions and
`execute_swap` checks. The checks are: account fence, balance post-checks, caps, mint rules, replay receipts and a
stop-only admin. The document also covers the executor service, the threat model, value at risk, the test plan, the
rollout and the decisions needed. No code was written. Phase 5 waits for the owner's approval of section 12.

### Phase 4 follow-up — option B evaluated (2026-12-09)

Swig evaluated from source (see `docs/TRADING_VAULT_DESIGN.md`, "Option B evaluation"):
- it can automate **buys** within caps on an audited, live program;
- it cannot automate **sells** of newly bought tokens;
- it does not force swap output back into the wallet.

Open decision for the owner: 5a (Swig, automated buys, one-click sells) or option A (custom program).

### Phase 5b — automated sells with OZRAN's own trading vault (devnet, 2026-12-09)

Plan approved by the owner ("موافق"): `docs/AUTO_SELL_PLAN.md`; the stage log is in its §10.
- **S1–S3:** program `programs/ozran-trading-vault`. Tests: 7 unit, 7 program, and 7 against the real CPMM.
- **S4:** deployed on devnet. Program `5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg`, config
  `A7C6bFcHK2DgDSN9ff81N24PLWnE7gB5eKKtkhUht1RS`.
- **S5:** server executor.
- **S6:** UI card `src/components/trade/vault-automation.tsx`, in 6 locales, plus a risk-page section.

- **S7 part 1:** a live devnet buy and sell through the deployed program (signatures in `AUTO_SELL_PLAN.md` §10).

Still open:
- **S7 part 2:** the server executor live. It needs `COPY_AUTOMATION_NETWORKS=devnet`, the `SWIG_EXECUTOR_KEY` secret
  and a funded executor.
- Audit before any mainnet use.

### Phase 5a — automated copy-trading buys on Swig (code done 2026-12-09; devnet run pending funds)

Approved by the owner. Built as described in `docs/TRADING_VAULT_DESIGN.md` §5a: Swig wallet owned by the user, a
limited executor role (swap program + SOL and WSOL recurring caps), server checks before every send, a replay guard in
the database, UI on the copy-trade page. Off by default; mainnet refused in code.

Changed files: `src/lib/swig/{automation,config,plan,executor,load}.ts`, `src/app/api/copy-trade/automation/route.ts`,
`src/app/api/cron/copy-automation/route.ts`, `worker.ts`, `prisma/schema.prisma` + migration `copy_automation`,
`src/lib/trade/jupiter.ts` (swap-instructions), `src/lib/solana/cpmm.ts` (off-curve owners), `src/components/trade/
copy-automation.tsx`, `copy-trade.tsx`, `src/messages/*.json`, `scripts/fetch-programs.ts`, `scripts/gen-openapi.ts`,
`.github/workflows/deploy-cloudflare.yml` (fetches program binaries so LiteSVM tests run in CI; syncs the two settings),
tests listed in the design doc.

To try it on devnet: set repository variable `COPY_AUTOMATION_NETWORKS=devnet` and secret `SWIG_EXECUTOR_KEY` (a new
key, JSON array, funded with ~0.1 devnet SOL for fees), redeploy, then use the card on the copy-trade page.

Follow-up the same day: automation expiry (1/7/30 days, server-enforced; migration `copy_automation_expiry`), the
executor runs every minute (second cron in `wrangler.jsonc`), one signal read per leader per run, and a low-funds stop
for the executor. Legal: Persian and Russian legal texts translated (all locales now show "the English version
applies"); Launchpad terms §7 corrected (it said contributions were not accepted, but devnet contributions are);
risk disclosure gained "Automated buys". `TERMS_VERSION` and `LAUNCHPAD_TERMS_VERSION` bumped to 2026-12-09, so
project owners accept the new Launchpad terms at their next submission. Test: `tests/integration/copy-automation.db.test.ts`.

### Phase 6 — Mainnet procedure (written 2026-12-09)

`docs/MAINNET_DEPLOYMENT.md`: what is live and what evidence each feature still lacks, then:
- the audit sign-off;
- a reproducible build with `solana-verify` (the mainnet workflow still uses `cargo build-sbf`, to be changed after the
  audit);
- an upgrade authority on a Squads multisig with a time lock, rehearsed on devnet;
- the guarded deploy workflow;
- the feature flag and rollback;
- the small-amount smoke tests, monitoring and announcement.

`docs/EVIDENCE.md` gained M6 (mint more on mainnet).


### Code review of Phases 0–3 (2026-12-09)

A code review of `9777f09..5d82498` found 8 issues. All are fixed with tests:

| Finding | Fix |
|---|---|
| Token-2022 metadata could be edited after "make immutable" (pointer authority counted as update authority) | `PATCH /api/tokens/[id]/metadata` uses only the real metadata update authority for Token-2022 |
| A sale with soft cap 0 could never be cancelled, even with nothing raised | `cancel` allowed while `total_raised == 0`; `canCancel` and UI match; new program test |
| The pre-sign check missed a second hidden Jupiter route spending another token | At most one trade instruction (`TxPolicy.once`). The simulation also watches every writable token account the wallet owns, and rejects any unchosen token going down |
| A FAILED action record blocked every retry with 409 | Same user + token + action may re-verify a FAILED row; confirmed or foreign rows still get 409 |
| Order relay rejected orders whose wallet added Lighthouse or Memo instructions | `WALLET_ADDED_PROGRAMS` accepted by the relay only (they cannot move funds) |
| Copy-bot order lost for good when the price moved | Re-quoted and kept "ready" with a notice; the user approves the new numbers |
| Make immutable could send a partial or empty transaction when another key holds an authority | Button disabled in that case; empty instruction lists are never sent |
| Old-layout sales would be unreadable after the upgrade | Checked on devnet: **no launchpad accounts exist**, so nothing is locked. Rule for the future: any layout change on a program that holds sales needs a migration (realloc) instruction, or a new program id |

### Polish and reliability pass (2026-12-09)

Evidence (devnet, workflow `Devnet evidence`, signatures in `docs/EVIDENCE.md`):
- Token creation, mint more, make immutable, revoke, with the refused mint after revoke: 25 checks PASS.
- Full launchpad sale lifecycle (success path and cancel/refund path): 18 checks PASS, including the program's
  refusals.

Fixes found by crawling every page (desktop and phone; en, fa, ru) and by load-testing production:
- **Intermittent 500 / 503 (Cloudflare error 1102, CPU limit) on app pages under load.** About a third of
  requests failed. Prerendered pages are now served from static assets (`open-next.config.ts`,
  `x-opennext-cache: HIT`); afterwards 40 of 40 requests returned 200.
- **Market list sometimes returned 502 when Jupiter rate-limited us.** Each Worker instance used to call the upstream
  itself. Market data now also uses the platform Cache API (`src/lib/market/cache.ts`, `sharedCached`), and the last
  good value is kept for a day for upstream failures. Tests: `tests/unit/cache.test.ts`.
- **`__name is not defined` on every page in production.** The theme boot script failed before paint. A shim was
  added to `src/lib/prefs-boot.ts`.
- **The sidebar network box always said "Solana Mainnet", even on devnet.** It now follows the selected network.
  Changed: `/api/platform/network?network=devnet`, `network-pulse.tsx`, plus a new `landing.network.devnet` key in
  6 locales.
- **A row on the Analytics page overflowed the screen on phones.** Fixed in `analytics-view.tsx`.

Visual polish (all switched off by Settings → Animations "off" and by the OS reduced-motion flag):
- Card spotlight that follows the mouse (pointer devices only).
- Light sweep on primary and metal buttons.
- Top progress line on page changes.
- On the home page: hero colour fields, 3D tilt and a turning light ring on the market panel, and a scroll
  progress line.
- Fine grain on dark backgrounds (desktop only) and a quiet scrollbar.

Files: `src/components/providers/fx.tsx` (new), `src/app/globals.css`, `src/components/ui/button.tsx`,
`src/components/landing/{hero,site-header}.tsx`.

Checks: tsc, eslint, i18n clean; Vitest 179 passed (1 skipped); Playwright 151 passed.

Remaining limitations:
- The home page and `/fees` are still rendered per request, because they show the live fee.
- The in-dev-only React warning about the inline script on the 404 page is harmless and was left as is.
