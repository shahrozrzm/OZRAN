# Test evidence — launchpad expansion

Every result below was produced by a real run on 2026-12-12. Signatures are copied from the workflow output and can be opened in Solana Explorer with `?cluster=devnet`. Three of them were also checked independently through `getSignatureStatuses` (finalized, no error): the curve A migration, the curve B migration and the lock claim. **Nothing here ran on Mainnet.**

## 1. Automated suites

| Suite | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | clean |
| Lint | `npx eslint` (changed files) | clean |
| i18n (6 locales) | `npx tsx scripts/check-i18n.ts` | 3850 keys, 0 problems |
| Unit + integration (real Postgres) | `npx vitest run` | **88 files, 495 passed, 1 skipped** (final run, at commit `d4d65a8` plus these docs) |
| Rust program tests | `cargo test -p ozran-launchpad` | lib 18, curve 8, curve_props 4, layout 1, props 4, sale 21, vectors 1: all ok. Also passed in CI ("Launchpad program (Devnet)", test job). |
| e2e, desktop Chromium | `curves.spec`, `trust-simulator.spec` | 15 passed |
| e2e, desktop + mobile | `launch.spec`, `trust-ui.spec`, `smoke` | 57 passed |
| e2e, Firefox + WebKit (CI) | "Browser matrix" | success for `8d09ae1`, `17c04a0`, `ffdbbba`, `0b88686` |

### New tests in this expansion

| File | What it proves |
|---|---|
| `programs/ozran-launchpad/tests/curve.rs` | create checks (mint fixed, fees, AMM, deposit); exact buy/sell amounts and fees; an emptied creator wallet cannot block trading; every launch-protection limit; graduation and migration into a real CPMM pool with LP burned; LP lock released only to the creator after the lock; vesting released on schedule to the beneficiary only; tranche validation |
| `programs/ozran-launchpad/tests/curve_props.rs` | property tests: no profitable round trip; reserves always cover what is owed |
| `programs/ozran-launchpad/tests/vectors.rs` | writes the byte vectors the TypeScript client is checked against (fails if stale) |
| `tests/unit/curve-client.test.ts` | TS curve maths equals the Rust vectors; instruction data and account layouts match; validation mirrors the program; only our program's log lines are trusted |
| `tests/unit/launchpad-curve-logic.test.ts` | phases and backoff; analytics (candles, summary, positions, first-block buyers); ranking (criteria, safety filters never reorder, sponsored separate); creator reputation (levels, signals, gaps, no score); vesting verification; sell presets 25/50/75/100 % |
| `tests/unit/trust-score.test.ts` | every Trust Score factor and outcome, incl. the OZRAN factors; loader failure is a limitation, not a pass |
| `tests/unit/sim-curve.test.ts` | curve simulator: validation, scenarios stop at graduation, sold + pool + burned = deposit, warnings, CSV |
| `tests/integration/project-review.db.test.ts` | review route + public history: transitions, required reasons, checklist validation, notes hidden from the public |
| `tests/integration/curve-indexer.db.test.ts` | indexer ignores failed and forged transactions, records trades once; a reported migration needs a real event; cranker waits without a key, backs off, then MANUAL_INTERVENTION + alert |
| `tests/e2e/curves.spec.ts`, `trust-simulator.spec.ts` | discovery criteria and validation, curve page, creator page, curve simulator mode |

## 2. Program deployment (Devnet)

| | |
|---|---|
| Workflow run | [48988345609](https://github.com/shahrozrzm/OZRAN/actions/runs/48988345609) — success |
| Program | `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3` |
| Build | commit `ffdbbba` (includes fee fix `f55db12`) |
| Check | "Deployed program equals this build": `MATCH: 583411939dbd6d7146a1a4520ce0f830802c69406362494f49268ccfe189dc13` |
| Upgrade authority | Devnet deployer `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK` (Devnet SOL provided by the owner) |

## 3. Devnet end-to-end evidence on that build

Run [48989336235](https://github.com/shahrozrzm/OZRAN/actions/runs/48989336235) (`scripts/curve-devnet-e2e.ts`, parts A, B, lock) gave **RESULT: PASS**.

The run used throwaway wallets. It funded them first: `oHykY73mLZDBy3zd1yB1YM9TBaga5CcxFdEAqPpncxFuuCNNHS6sj6KQYQhFwUVAyYpGC7QACgL1LhnjnefkLXU`.

### Curve A — protection, trading, graduation, migration with LP burned

- Curve `7PMv5hi4JvRjaNGAiBXgcytsGivpad7P7pUdTfkr2ZFJ`
- Pool `DxqGqa9SaDCiXcJcrbocq2vWbBE1XkUZasNTHv4x5qLK`

| Step | Signature / result |
|---|---|
| create token, mint 1B, revoke mint authority | `4MxNTWEQpv4wuM9Gj7zmH6UEUfvNFuzCXEZpLUU7zQu9fZr1ZTSuKS5G8RmRMALXE9TJNmXf9ho7Rg9UJ1bkA8n4` |
| create curve | `3isSCg5YkjyU4VYWJ3Pndp99WnNxsNuhxhG3cu4HN3X6y2cHamWRBvgTbYCK7cZAYGRfUs6HG5iJpU1tCXrqKFam` |
| buy 0.03 SOL inside the protection window | `5evvBnwP53C3jTPXA6tRDdFRLPrcCHUc93H8HQmircQP4yiDyR9tEySHx1TAZg3xXrE8UAZdH1XDcKGRs3vKyzeU`. PASS: exact quoted tokens; platform fee reached the treasury; reserves equal the client's quote. |
| second buy over the protection cap | refused: `ProtectionWalletLimit` |
| sell during the no-sell window | refused: `SellLocked` |
| migrate before graduation | refused: `NotGraduated` |
| sell half after the window | `3hxsH7icAw7ftQvoDKCoKdoovyQ6tCf9ZKvC3GLgLNUr7defAaGsv8mi5b4ybhugBNhXGqXHziRFYnTG3CCqzqbG`. PASS: quoted SOL received; vault = rent + real SOL exactly. |
| buy to the threshold (client cuts the order) | `NVfcMMvFq8JsAHz9PucWMsRJVhezped9Kp5D6o6t4aCVeZzSzGmQBeQfZNf1jZ2Vv9PB5u72HfoWir13xL2ZSfw`. PASS: graduated at exactly the threshold. |
| buy after graduation | refused: `NotTrading` |
| migrate into Raydium CPMM, by a third wallet (permissionless) | `3KMJyhPXnp8k9zE1zvrv4DTSSqzXhsz3oUiGH96C4DFgqn6Zn9Ge8yoSCscgCBFKAGKHMUP2QodhuztEFqWaTqv2`. PASS: pool and LP mint are the CPMM PDAs; the pool holds 0.16 SOL and the expected tokens; the pool opens at the curve's final price (8.742857e-7 both); unsold tokens burned; LP burned (circulating LP 0); the leftover reserve went to the creator. |
| swap 0.005 SOL in the new pool | `4XBVqZLhei12Ascsm3av4vCocKLjq6Tece2DVGZJdeMqQkNM36Ga4kcaVZFnDjq1nM3M4U2bCZwodcbUs7P5Rc9D`. PASS. |

### Curve B — LP locked for one day

- Curve `53CFGQdKS64bMNUPxiYahcDkhL2gTxn12fmyPiWdgfuU`
- Pool `66ws3vys2RWU5FovS1QCo2eUgwrLGkmjPGMb1VM9PNXW`

| Step | Signature / result |
|---|---|
| create token | `2aNi9zcHyCtFWU1Umsnz8fuXHsZG4LLVQ4JZ1oGwZ4XFE6qkSBwC5UwE2vjUJvctMYgZwmD93JLyXFkKMNZ4GT81` |
| create curve (LP lock 1 day) | `3ZA1cMxHBe2AvyDHVagUeXB4qAz21WSC9YbjrAVE1fzQdS28KcDsNFhgc6Ct2aKzpRtc3gLS1q7qqhj9aA5ScHa3` |
| buy to the threshold | `2pfiB3KVBJxmsKLBL1xg327oc9RQhVQ3oQ6MCiWa8om1Y9SRGrYDueXty9YrCP93qzCNZvw3wYa4QnYS7Y74Z68L`. PASS: graduated. |
| migrate | `FijHZ7D6rsqffGYwYVAy1eYNZHwGMnWa7SHjgAe3eVUccPcKkj5KunYEkzAbYF47XpL8CeGPVsEjwRkY5gUz7WX`. PASS: LP held by the program until the unlock time. |
| early withdrawal by the creator | refused: `StillLocked` |
| withdrawal by another wallet | refused: `Unauthorized` |
| swap 0.005 SOL in the pool | `3PaUwJ5F5zYo6mkadKZ57V5ZrGXGWu4pAbDyVZbZzKVLBpcx7vxSWxJD4F5DqJm6CajivpgKRVCHYbS84i3DS9Aw`. PASS. |

The release of the locked LP after the unlock time is covered by the Rust test `locked_lp_is_released_only_to_the_creator_after_the_lock`. It is not on Devnet yet, because the lock lasts one day.

### Token lock — tranche vesting

- Lock `Hwa5X4FckQFXZANRjnTvHFvJNjfNJe4utuqZjssJJnaF`

| Step | Signature / result |
|---|---|
| create token | `32JpmANkTGfwQXaEtNahMSmRUHz9RBysCG3kqAhAjUZbAcq7U1yL1kNKu4FyY5So2BFuVo4T1eoRWNrA6P82fuQT` |
| lock 100M (25 % after 40 s, 75 % after a day) | `5udgP3SK37tinXFoueZZfCoE47ufdGXhbUn1zrMNuMXETMomW4sQ7bVgiuEaePnMjeLs3DHsctVU91WxkHxxVvkc`. PASS: schedule stored as sent. |
| claim by a stranger | refused: `NotBeneficiary` |
| beneficiary claims the first tranche | `3quf3eezFwsewG5bmg9b6z1YsH5iKVKpMWb3XvqoJDdxrieEr3Wostj5UjPCpXMuKwb6mmFZRAVsYtrb9WXKZtSL`. PASS: exactly the first tranche. |
| second claim early | refused: `NothingToClaim` |

### Throwaway SOL returned to the deployer

- `2edHMNc4RMEaa3E8eNhrBnZRKDoxEQiFwa4JFrKkXbcNrg8cWyQPc8iSynP1TD7vXGir3ESjfWACSSVkLRcJFMaX`
- `5aKkgLGurMQWu5KYBeSKUChR8UHGtxBRDzZ1PSvTxZFqZBJCvk1pAYUStU37piyTEJeGo6aQDMmQdkf4PPJLBynN`
- `3KabrzMk6wyFw82A5a91bUy9TVqC2y6NBGDJDo3zs6hArvEnnVmh31HC1krumzT4Lq5RDUEzekF3LYiTq4gGDYSS`

### Earlier runs (previous build `7dcc3988`, before the fee fix)

- [48981817160](https://github.com/shahrozrzm/OZRAN/actions/runs/48981817160): curve A, LP burned.
  - Curve `9wqhzaEypEcA88uZxvg79WFCWVio3vB8My9YBLrSN7jN`
  - Pool `8Hw9xLBndkHoZCMu8nDcSiiKVfTELo7MCCUJ8kUMhEsi`
  - Migrate `4Tusg5RYKTi9yZYWcN5dZrirYhwqt6tMsoVR3MmNmyjzt4YwwPSunJBVXYE8UdsJ6tH9zjaD1qURGu6P5PJQSmFn`
- [48982100025](https://github.com/shahrozrzm/OZRAN/actions/runs/48982100025): curve B (LP locked) and a token lock.
  - Curve `Cinq9oBhrNvSmRbMu2F9KgdWkKXPjcMz8JhrtBxqTMC5`
  - Migrate `4ULqCHmhUGLMfENUMLMEMcT5Fyjsw1Kh1v97YQ3wBsgszFGQ9fZ5Z7bASbgbsuGqmGUPy5qZfwyG2zofiMHwksiR`
  - Lock `31YVHuLXR1zv3s6GFrKJSiGCmKhwhHURAdrR7tXCKeEf`
  - Claim `4Kk8rfbfUiGgC5bjWkbeRbokE26yC4mEGu1SXUpcfGmqbz2zvqwyqUnJZL42gw5ZASpSb9P2bmERjk4UFk5e4rPZ`

  The app's local server indexed these curves. The Trust Score showed curve A's LP as burned (99.99 %), curve B's LP as locked, and the creator as "clean (2 launches)".

## 4. Not covered by evidence

| Item | Why |
|---|---|
| Anything on Mainnet | Not deployed. Requires owner approval, an audit and a funded deployer. |
| The cron cranker migrating on the live site | `CURVE_CRANK_KEY` is not set (owner action). Migration was done permissionlessly by a third wallet in the evidence run, and the cranker logic is integration tested. |
| An empty creator wallet on Devnet | covered by the Rust test only |
| LP release after a real one-day wait on Devnet | covered by the Rust test only |
| Meteora migration | not implemented |
