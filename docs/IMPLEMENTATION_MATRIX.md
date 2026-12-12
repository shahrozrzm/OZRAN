# Launchpad expansion — implementation matrix

Status vocabulary (several can apply):
- **Implemented**
- **Unit tested**
- **Integration tested**
- **Devnet verified**
- **Mainnet deployed**
- **Mainnet verified**
- **Requires audit**
- **Requires external service**
- **Requires owner action**
- **Not implemented**

No feature in this table is **Mainnet deployed** or **Mainnet verified**. The launchpad Mainnet gate (`NEXT_PUBLIC_LAUNCHPAD_MAINNET`) is off by default. The program is not deployed on Mainnet.

The earlier 19-phase matrix for the rest of the platform is in `FINAL_DELIVERY_REPORT.md`.

| # | Capability | Status | Where | Notes |
|---|---|---|---|---|
| 1 | Bonding curve engine | Implemented · Unit tested · Integration tested · Devnet verified · Requires audit | `programs/ozran-launchpad/src/curve.rs`, `curve_math.rs`; `src/lib/launchpad/curve.ts` | Constant-product virtual reserves; TS maths cross-checked against Rust vectors. UI: quotes, slippage, 25/50/75/100 % sell, MAX. `BONDING_CURVE_SPEC.md` |
| 2 | Graduation and Raydium CPMM migration | Implemented · Unit tested · Integration tested · Devnet verified · Requires audit · Requires owner action (crank key) | `migrate` in `curve.rs`; `src/lib/server/curve-migrator.ts`; `/api/cron/curves` | Migration verified on Devnet (permissionless, by a third wallet) with LP burned and with LP locked. Six phases, backoff, MANUAL_INTERVENTION + alert, public history. Automatic migration by the live site's cron needs `CURVE_CRANK_KEY` (not set). Meteora: **Not implemented** (modular design documented). `LIQUIDITY_MIGRATION.md` |
| 3 | Anti-sniper protection | Implemented · Unit tested · Devnet verified | `curve_buy` / `curve_sell` checks; `curve-analytics.ts` monitoring | On chain: start time, max buy / sell / wallet, protection budget, one buy per slot, no-sell window. Off chain (labelled monitoring): first-block buyers, top-buyer share. **No claim of full bot or MEV prevention.** `ANTI_SNIPER_AND_LAUNCH_PROTECTION.md` |
| 4 | Launch protection config, public | Implemented · Unit tested · e2e tested | curve create form; curve page "Protection" card | Read from the curve account; shows what is enforced on chain versus monitored |
| 5 | Liquidity lock with on-chain proof | Implemented · Unit tested · Devnet verified · Requires audit | `withdraw_lp`; `src/lib/server/liquidity.ts` | Badge only from pool and curve accounts. Early and stranger withdrawals refused on Devnet. Release after unlock: Rust test only. |
| 6 | Vesting verification (on chain vs declared) | Implemented · Unit tested · Devnet verified (locker) | `locker.rs`; `compareVesting` | Linear and tranche locks, no revocation. The declared share is compared with OZRAN locks. `LIQUIDITY_LOCK_AND_VESTING.md` |
| 7 | Liquidity verification | Implemented · Unit tested | `/api/launchpad/liquidity` | Raydium CPMM LP burned / locked / held, read on chain. Third-party lockers are shown as **unverified**; reading them is **Not implemented**. |
| 8 | Project verification | Implemented · Integration tested | review route; `/api/projects/{id}/reviews`; verification card | Unreviewed / Pending / Approved / Rejected / Suspended; reasons required; checklist; public history. Approval is labelled "not an audit" everywhere. `PROJECT_VERIFICATION.md` |
| 9 | Advanced Trust Score | Implemented · Unit tested | `src/lib/trust/score.ts`; `trust-ozran.ts` | Every factor with value, points, status and source. New OZRAN factors: curve LP, vesting locks, creator history. Missing data is never a bonus. `TRUST_SCORE.md` |
| 10 | Launch analytics | Implemented · Unit tested · e2e tested | `curve-analytics.ts`; `/api/launchpad/curves/{a}/analytics` | From program events only; estimates labelled; cached and rate-limited. `LAUNCH_ANALYTICS.md` |
| 11 | Advanced simulator (curve mode, three scenarios) | Implemented · Unit tested · e2e tested | `src/lib/sim/curve.ts`; simulator "Bonding curve" tab | Uses the same quote maths as the program; labelled as estimates; CSV and JSON export |
| 12 | Creator reputation | Implemented · Unit tested · e2e tested | `reputation.ts`; `/app/launchpad/creators/{wallet}` | No numeric score: history level, signals with sources, gaps. `CREATOR_REPUTATION.md` |
| 13 | Ranking and discovery | Implemented · Unit tested · e2e tested | `ranking.ts`; `/app/launchpad/curves` | Published criteria; safety shown and filterable, never ranked. Sponsored items are separate and labelled. **Selling** placements: **Not implemented** · Requires owner action. `LAUNCHPAD_RANKING.md` |

## Cross-cutting items

| Item | Status |
|---|---|
| Six locales (en, fa, ru, zh, es, ar) | Implemented · i18n checker: 0 problems |
| Light and dark themes, mobile layout | Implemented · e2e desktop + mobile; Firefox and WebKit in CI |
| Integration with existing pages | Curves are a tab of the existing launchpad. The Trust Score, simulator, project pages and admin review were extended, not duplicated. |
| Recurring cost | No new paid service. Uses free public RPC, the existing Postgres and the existing Worker cron (`COSTS.md`). |
| Mainnet | Not deployed · Requires audit · Requires owner action. See `MAINNET_READINESS_REPORT.md`. |

## Test totals (final run for this report)

- vitest: 88 files, 495 passed, 1 skipped.
- Rust: all program tests pass.
- e2e: 15 + 57 passed locally; Firefox and WebKit green in CI.
- Devnet evidence: PASS.

Details are in `TEST_EVIDENCE.md`.
