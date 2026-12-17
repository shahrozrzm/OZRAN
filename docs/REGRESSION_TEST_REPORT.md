# Regression test report — engineering audit (2026-12-17)

Branch `claude/live-qa`: baseline 46468fb, plus the 10 fix commits below (BUG-005, BUG-015, BUG-017 and BUG-018 were added
after the owner approved the BUG-005 work). Every fix has a test that **fails on the code
before the fix** and passes after. Each test was checked by running it with the fix stashed. All runs are local, in
this container, against the local test database (`localhost`, not production).

## Fix → test → proof it catches the bug

| Fix | Commit | Test | Before the fix | After |
|---|---|---|---|---|
| BUG-007 missing keys | 1f3646c | `tests/unit/i18n-usage.test.ts` (4) | 2 failed: lists `curves.create.fees`, `common.description` | 4 passed |
| BUG-010 RESTRICTED bypass | 7a6bc01 | `tests/integration/project-restricted.db.test.ts` (3, real DB) | `expected 400 to be 403` | 3 passed |
| BUG-011 RPC error = missing | 6e23180 | `tests/unit/reconcile-route.test.ts` (2), `tests/unit/reconcile.test.ts` (+3) | `['match','missing']` instead of `['match','unverified']` | 8 passed |
| BUG-014 swallowed review move | 71efe46 | `tests/integration/project-launch-review.db.test.ts` (2, real DB) | `expected 200 to be 500` | 2 passed |
| BUG-008 shared in-flight promise | 89b9490 | `tests/unit/cache.test.ts` (+4) | same scenario with process-wide sharing: "promise rejected … request A was killed" | 8 passed |
| BUG-013 cached failed key | 730b466 | `tests/unit/web-push-key-retry.test.ts` (1) | `called 2 times, but got 1 times` | 1 passed |
| BUG-016 silent cron failure | 2133b11 | `tests/unit/cron-curves-errors.test.ts` (1) | `expected undefined to deeply equal [{…}]` | 1 passed |
| BUG-015 one fee, two creations | 6b053a3 | `tests/integration/token-finalize-guards.db.test.ts` (BUG-015 test, real DB) | `Unique constraint failed on the constraint: FeeReceipt_signature_network_feeKey_key` | passed |
| BUG-017 other user's record changed | 6b053a3 | same file (3 BUG-017 tests), `tests/unit/verify-token.test.ts` (+1) | A's confirmed record became `"status": "FAILED"`; no `foreign` flag | passed |
| BUG-018 creation listed twice | d4ee1c3 | `tests/integration/tx-center-creator.db.test.ts` (+1) | `expected [ … ] to have a length of 1 but got 2` | passed |
| BUG-005 token unrecorded after tab close | c9292b3 | `tests/integration/token-reconcile.db.test.ts` (5), `token-prepare-mint.db.test.ts` (3), `token-submit-race.db.test.ts` (+1), `tests/unit/pending-creations.test.ts` (4) | 8 failed: no recovery job, mint not stored at prepare, another mint accepted at submit | all passed |

Note on BUG-008: the new test uses a hook (`__setInflightScope`) that the old code does not have. The proof is therefore
the same scenario run with process-wide sharing, which is exactly the old behaviour and what Node still does.

Notes on BUG-005 / 015 / 017:
- With the code of both commits stashed, 13 of the new tests failed. Two passed on both versions on purpose: the user's
  own failed transaction is still recorded as FAILED, and a page that sends no mint at prepare still works.
- `tests/unit/pending-creations.test.ts` covers a new module, so it cannot run on the old code.
- The chain is mocked in these tests. Separately, `findMintCreationSignature` was run **read-only against Devnet**
  for the two QA tokens of BUG-005 (QAB1 `DUq8wJAN…`, QAB2 `CVpPfiAZ…`). It returned `3N7NAqsi…oTaW1` and
  `3mjBXuDL…MqkucE`, the creation signatures recorded in the QA report, and `null` for a fresh address. No
  transaction was sent.

## Full validation after all fixes (re-run on the final commit d4ee1c3)

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | pass |
| Lint | `npm run lint` | pass (0 problems) |
| Translations | `npm run i18n:check` | 4 322 keys, 0 problems |
| Unit + integration | `npx vitest run` | **127 files, 683 passed, 1 skipped** (live S3 test, needs credentials) |
| Production build | `npm run build` | pass, 0 warnings, 560 static pages |
| End-to-end | `npx playwright test` against `npm run start` (Chromium desktop + mobile) | **226 passed** |
| Rust programs | `cargo test --workspace --release` | **92 passed, 0 failed** (run on baseline; no Rust changed in this audit) |
| Backup script | `scripts/db-backup.sh` against the local database | pass: restore test identical (64 tables, 13 343 rows), decrypt check OK |
| 6 locales × desktop/mobile crawl | `crawl2.js` (QA scratchpad) against `npm run start` | **732 page loads, no issues** (details below; run before BUG-005, which adds no visible text) |

Baseline before the fixes: vitest 117 files, 643 passed, 1 skipped. The difference (+10 files, +40 tests) is the new
regression tests. No existing test assertion was changed, skipped or removed. Existing files that gained tests:
`reconcile.test.ts` (3 tests, one more import), `cache.test.ts` (4 tests; its `afterEach` also resets the new
in-flight scope hook), `verify-token.test.ts` (1 test), `token-submit-race.db.test.ts` (1 test; its helper takes an
optional mint) and `tx-center-creator.db.test.ts` (1 test).

## Locale and layout crawl

Run against the local production build (`npm run start`). 61 routes × 6 locales × 2 viewports (1440×900, 390×844
touch). Checks per page:
- HTTP status (404 expected only for the unknown page);
- horizontal overflow;
- visible `undefined` / `NaN` / `[object Object]` / `MISSING_MESSAGE`;
- strings that look like raw message keys;
- page errors and console errors;
- same-origin 5xx;
- `dir` (`rtl` for ar/fa, `ltr` otherwise) and `lang`.

Result: **732 page loads (61 routes × 6 locales × 2 viewports; 58 fixed routes plus launchpad project pages found on
the list page), no issues.** `fa` and `ar` pages carry `dir="rtl"`; the others carry `dir="ltr"`, and each page's
`lang` matches its locale. The crawl looks for these problems; passing it is not proof that every text is translated
well or that every layout is visually right.

## What these tests do not cover

- Firefox and WebKit: run by CI ("Browser matrix") only on pushes to the production branch; not run here. It passed
  on the deploy push (run 50055944848).
- Production behaviour of the fixes beyond the checks in [BUG_REGISTER.md](BUG_REGISTER.md#production-deployment-2026-12-17)
  (deployed 2026-12-17 in d95e9cb; Firefox/WebKit browser matrix passed on that push, run 50055944848).
- The BUG-005 recovery job against a real wallet-signed Devnet creation with the page closed. The tests mock the chain;
  only the signature lookup was run against Devnet (read-only). No Devnet transaction was sent in this audit.
- The CPU cost of the recovery job in the Cloudflare monitor run (one extra query per run when idle). Not measured;
  check the monitor job in Cloudflare observability after a deployment.
- Real wallet signing in the browser: e2e uses test doubles; on-chain flows were last exercised on Devnet in the earlier QA rounds.
- One e2e request to `static.datapi.jup.ag` was refused by this container's network proxy; the test that loads it still passed.
