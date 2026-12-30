# Test results — 2026-12-12

Every result below was produced by actually running the command on this date, unless the status says otherwise. No test was removed, no assertion was weakened, and no failing test was marked as passed.

Status words: **executed-passed**, **executed-failed**, **not executed**, **needs external/manual**.

## Summary

| Suite | Command | Result | Status |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | 0 errors | executed-passed |
| ESLint | `npx eslint .` | 0 errors, 0 warnings (was 0 / 3 at the start) | executed-passed |
| Translations (6 locales) | `npx tsx scripts/check-i18n.ts` | 3,852 keys, 0 problems | executed-passed |
| Production build | `npx next build` | success, 470 prerendered pages | executed-passed |
| Unit + integration (incl. real Postgres DB tests and LiteSVM program tests) | `npx vitest run` | 93 files; **520 passed, 1 skipped**, 0 failed (after LP-2 and B-7; 91 files / 512 at the first report) | executed-passed |
| Rust programs | `cargo test --workspace` | **83 passed**, 0 failed (details below) | executed-passed |
| End-to-end, Chromium desktop + mobile (Pixel 7) | `E2E_BASE_URL=http://localhost:3100 npx playwright test --trace off` | **179 passed** (158 desktop, 21 mobile), 0 failed | executed-passed |
| End-to-end, Firefox + WebKit | CI workflow "Browser matrix (Firefox, WebKit)" | Firefox 158 passed, WebKit 179 passed, 0 failed (see "CI") | executed-passed (CI) |
| Dependency audit | `npm audit --omit=dev` | 7 moderate (one upstream chain, S-5), 0 high/critical | executed — accepted |
| Secret scan | `git grep` for key, seed and token patterns over tree and history | only `.env.example` without values | executed-passed |
| API security probe | `probe.mjs` (1,214 requests, local production build) | 0 leaks; 2 × 502 → fixed (B-3) and re-checked by unit test | executed; issue fixed |
| Devnet on-chain flows | "Devnet evidence" workflow | **not re-run** in this task: no program change. Last evidence on the same program build: runs 48988345609, 48989336235 (`TEST_EVIDENCE.md`) | not executed (prior evidence valid) |
| Mainnet | — | Not allowed by the task | not executed |
| Real wallet apps (Phantom/Solflare on phones), hardware wallets | — | Simulated in e2e only | needs external/manual |
| S3 upload driver against a real S3 server | `storage.test.ts` live block | the 1 skipped vitest test; production uses the `db` driver (L-3) | needs external |

### Rust detail

| Crate / file | Passed |
|---|---|
| `ozran-launchpad` lib | 18 |
| `ozran-launchpad` tests/curve.rs | 8 |
| tests/curve_props.rs | 4 |
| tests/layout.rs | 1 |
| tests/props.rs | 4 |
| tests/sale.rs | 21 |
| tests/vectors.rs | 1 |
| `ozran-trading-vault` lib | 8 |
| tests/cpmm.rs | 11 |
| tests/props.rs | 7 |
| **Total** | **83** |

The program logs printed during these tests ("custom program error: 0x1b5a" and similar) come from negative tests that expect the program to refuse the call.

## New or changed tests in this task

| Test | Count | Proves | Failed on old code? |
|---|---|---|---|
| `tests/unit/send-tx-errors.test.ts` | 7 (was 2) | timeout → `TX_UNCONFIRMED`; failure/expiry mapping; source guard that no component ignores an unconfirmed result | Yes (guard checked on the old `trade-panel.tsx`) |
| `tests/integration/project-review.db.test.ts` | 8 (3 new) | atomic transitions, 409 on a lost race, one history row, reject/suspend rules, owner edit history | Yes (checked with `git stash`) |
| `tests/unit/validators-signature.test.ts` | 3 (new) | only 64-byte base58 signatures accepted | Yes (old regex accepted them) |
| `tests/integration/admin-roles.db.test.ts` | 4 (new) | only a Super Admin can grant/remove/restrict Super Admin or grant role management | Yes |
| `tests/unit/api-retry-after.test.ts` | 2 (new) | 429 sends `Retry-After` | Yes |
| `tests/unit/program-deployed.test.ts` | 4 (new, B-7) | an RPC error is reported as unknown, never as "not deployed"; last known value kept | Yes (route test) |
| `tests/integration/curve-listing.db.test.ts` | 4 (new, LP-2) | other-treasury curves not ranked or sponsored; page data still marks them; no hiding without a configured treasury | Yes (2 fail without the filter) |
| `tests/integration/trade-record-pool.db.test.ts` | 8 (fixture only) | fixture uses real 64-byte signatures; **no assertion changed** | — |

## Failures seen during the task, and their cause

| When | What failed | Cause | Outcome |
|---|---|---|---|
| First full e2e run | 11 tests | A stale `next-server` process served mixed build files (test setup) | Clean restart → 31/31 of those specs passed, then 179/179 |
| Second full e2e run | 1 test (`push.spec.ts` sign-in) | Wallet-challenge rate limit (20/min/IP) hit by a fast full run | Helper now honours `Retry-After` (B-5); limit unchanged; third run 179/179 |
| First full vitest after B-3 | `trade-record-pool.db.test.ts` (6 tests) | Unrealistic signature fixture | Fixture fixed (B-4); 512 passed |
| CI deploy of `d13c370` | Same as above | Same | Gate blocked the deploy as intended; fixed in `ee60f1f` |

## CI

After `c91f755` (LP-2): run [49023899559](https://github.com/shahrozrzm/OZRAN/actions/runs/49023899559) passed with **1 flaky test per browser** (failed once, passed on retry): Firefox `curves.spec.ts:6` (create-curve form missing → root cause B-7, fixed) and WebKit `sale-room.spec.ts:3` (`toHaveURL` timing on the dev server; passed on retry and in every other run; not changed). Local full Chromium run after the B-7 fix: 179/179.

After `82abac8` (B-7): run [49025279031](https://github.com/shahrozrzm/OZRAN/actions/runs/49025279031): WebKit **179 passed**; Firefox **157 passed + 1 flaky** — `launch.spec.ts:40` (market view switch clicked before hydration, so the click was lost; passed on retry). The test now repeats the click until the page is interactive; the assertion is unchanged (local: 21/21 over 3 repeats). The run shows "cancelled" only because the next push superseded it after both jobs had finished.

Final code state `0f76e45`: browser matrix [49026342794](https://github.com/shahrozrzm/OZRAN/actions/runs/49026342794) — **Firefox 158 passed, WebKit 179 passed, 0 flaky, 0 failed**; deploy [49026342847](https://github.com/shahrozrzm/OZRAN/actions/runs/49026342847) — success (test gate passed).


All on commit `ee60f1f`:

| Workflow | Run | Result |
|---|---|---|
| Deploy to Cloudflare (gate: types, lint, translations, unit + integration) | [49022164878](https://github.com/shahrozrzm/OZRAN/actions/runs/49022164878) | success — 91 files, 512 passed, 1 skipped; deploy log "Mainnet enabled: false · Launchpad Mainnet: false" |
| Browser matrix — Firefox (production build) | [49022164972](https://github.com/shahrozrzm/OZRAN/actions/runs/49022164972) | **158 passed** (desktop project) |
| Browser matrix — WebKit (dev server) | same run | **179 passed** |

Earlier: deploy of `d13c370` ([49021374643](https://github.com/shahrozrzm/OZRAN/actions/runs/49021374643)) **failed at the test gate** (B-4) and was not deployed; the browser matrix run for `43aa965` was cancelled by the next push.

Live smoke check after the `ee60f1f` deploy (https://ozran.nova-eb45ca.workers.dev): `/`, `/app/launchpad`, `/fa/app/launchpad/curves`, `/api/launchpad/curves`, `/api/status` all 200 (1–2 s from this sandbox).

## 2026-12-30 — what had not been tried in the round of 2026-12-29

Nobody signed in, nothing was signed or sent, no money moved.

| What | How | Result |
|---|---|---|
| Firefox, guest specs | [52707005601](https://github.com/shahrozrzm/OZRAN/actions/runs/52707005601) | 216 passed, 6 skipped (Chromium only), 0 failed |
| Safari engine (desktop and iPhone size), guest specs | same run | 241 passed, 3 skipped, 2 failed: BUG-156 and a fault of a test |
| Both again after the correction (`47d9b7a`) | [52709145287](https://github.com/shahrozrzm/OZRAN/actions/runs/52709145287) | Firefox 217 passed, 6 skipped; Safari engine 244 passed, 3 skipped; 0 failed |
| Mainnet swaps: SOL to USDC, USDC to SOL, USDC to BONK, SOL to BONK, SOL to PYUSD (Token-2022) | Built by the site for a public wallet, checked by the site's own browser checks, run on trial against Mainnet's state | 16 of 17 right. One was refused because the price had moved more than the 1 % allowed; the site stops before the wallet is asked and says so |
| The same on `ozran.ir` | one SOL to USDC swap | right |
| Limit order, recurring buy on Mainnet | the same way | right, with the terms that were entered |
| Token creation on Mainnet: SPL and Token-2022, authorities kept and given up | trial run | 4 of 4 right |
| Token management on Mainnet: mint more, give up mint, give up freeze, make unchangeable, for SPL and Token-2022 | trial run together with the creation | 8 of 8 right |
| Cancelling a limit order on Mainnet | built for two open orders of the public, checked and run on trial | 2 of 2 right |
| 2-of-3 vault on Mainnet | trial run | right |
| Token, vault, copy-trading and trading-vault programs in a local Solana machine, database jobs | 18 files | 72 passed |

Not tried: cancelling a recurring buy (no open order was found among 27 recent transactions of that program), anything behind a sign-in, a real signature in a wallet, a transaction that is really sent. A trial run shows that the network would accept the transaction, not that a wallet app shows and signs it.

## 2026-12-30 — second guest round, releases `87a9161` and `34079b3`

Nobody signed in, nothing was signed or sent.

| What | Result |
|---|---|
| 58 pages in seven languages (phone or desktop, dark or light): page errors, console errors, width, own pictures, missing texts, headings, axe | No page error; the four faults BUG-157 to BUG-160, corrected in this release |
| 612 links of these pages | all right except BUG-157, which a guest's click does not show |
| 276 requests in the pages' code against 192 routes | every one has a route with the right method |
| 651 pages of the sitemap: title, description, canonical address, languages, picture, structured data | right; the About page got a real description |
| Keyboard, landscape phone, 200 % text, offline, blocked storage, no JavaScript | right |
| 16 pages with random clicks and broken input | no error |
| Unit tests | 1,111 passed, 1 skipped |
| Database tests that need no account | 42 passed |
| Browser tests as a guest, Chromium | 268 passed, 0 failed |
| Firefox and the Safari engine | `87a9161` ([52798168513](https://github.com/shahrozrzm/OZRAN/actions/runs/52798168513)): Firefox 231 passed, 13 skipped; Safari engine 257 passed, 1 passed on its second try, 10 skipped. `34079b3` ([52801916405](https://github.com/shahrozrzm/OZRAN/actions/runs/52801916405)): one test failed in both, because it named the newest release on the roadmap, which had changed. After the correction of the test ([52804454212](https://github.com/shahrozrzm/OZRAN/actions/runs/52804454212)): Firefox 231 passed, 13 skipped; Safari engine 258 passed, 10 skipped; 0 failed |
| A real wallet, a token, a pool and an unused address read from Mainnet by the bot's code | right |
| Live site after the release | right build, database ok, no page errors, layout shift 0.000 to 0.003, the wrong vault address leads to the list, the bot refuses a call without its secret |

Not tried: the bot's answer about a wallet in Telegram itself, the form for a new vault signed in, a real signature.
