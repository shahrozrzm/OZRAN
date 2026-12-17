# Regression test report — engineering audit (2026-12-17)

Branch `claude/live-qa`: baseline 46468fb, plus the 7 fix commits below. Every fix has a test that **fails on the code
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

Note on BUG-008: the new test uses a hook (`__setInflightScope`) that the old code does not have. The proof is therefore
the same scenario run with process-wide sharing, which is exactly the old behaviour and what Node still does.

## Full validation after all fixes

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | pass |
| Lint | `npm run lint` | pass (0 problems) |
| Translations | `npm run i18n:check` | 4 322 keys, 0 problems |
| Unit + integration | `npx vitest run` | **123 files, 663 passed, 1 skipped** (live S3 test, needs credentials) |
| Production build | `npm run build` | pass, 0 warnings, 560 static pages |
| End-to-end | `E2E_SERVER_COMMAND="npm run start" npx playwright test` (Chromium desktop + mobile) | **226 passed** |
| Rust programs | `cargo test --workspace --release` | **92 passed, 0 failed** (run on baseline; no Rust changed in this audit) |
| Backup script | `scripts/db-backup.sh` against the local database | pass: restore test identical (64 tables, 13 343 rows), decrypt check OK |
| 6 locales × desktop/mobile crawl | `crawl2.js` (QA scratchpad) against `npm run start` | **732 page loads, no issues** (details below) |

Baseline before the fixes: vitest 117 files, 643 passed, 1 skipped. The difference (+6 files, +20 tests) is the new
regression tests. No existing test assertion was changed, skipped or removed. Two existing files gained tests:
`reconcile.test.ts` (3 tests, one more import) and `cache.test.ts` (4 tests; its `afterEach` also resets the new
in-flight scope hook).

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

- Firefox and WebKit: run by CI ("Browser matrix") only on pushes to the production branch; not run here.
- Production behaviour of the fixes (nothing deployed).
- BUG-005 / BUG-015 (not fixed: waiting for approval).
- Real wallet signing in the browser: e2e uses test doubles; on-chain flows were last exercised on Devnet in the earlier QA rounds.
- One e2e request to `static.datapi.jup.ag` was refused by this container's network proxy; the test that loads it still passed.
