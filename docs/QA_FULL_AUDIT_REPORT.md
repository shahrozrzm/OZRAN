# OZRAN — Full QA, Functional Testing & Technical Audit

- **Date:** 2026-12-10
- **Commit audited:** `48447b0` on `claude/ozran-build`. This is also the commit deployed to https://ozran.nova-eb45ca.workers.dev ("Deploy to Cloudflare" succeeded 2026-12-09T23:19Z).
- **Evidence folder:** `qa-audit/2026-12-10/`. It holds the inventory, logs, API results, contract results, devnet evidence, screenshots, the Playwright HTML report and the tables. `qa-audit/2026-12-10/README.md` lists what is in it.
- **Ground rules followed:**
  - No application code was changed.
  - No Mainnet transaction was made and no SOL was spent. Devnet evidence was re-verified read-only.
  - Every write, attack and role test ran against a **local** dev server with a **local** Postgres; the probe scripts refuse a non-local `DATABASE_URL`.
  - Production received only read-only GET requests, plus two Google OAuth start/callback GETs that create no account.
  - No secret, key or seed phrase was requested, logged or committed. The probe scripts make throw-away ed25519 keys in memory only.
  - Every result below links to evidence. Anything that could not be executed is marked **BLOCKED** with what is required.

Status words used: **PASS** (executed, met expectation), **FAIL** (executed, did not), **INFO** (executed, behaviour noted, not a defect by itself), **BLOCKED** (not executed; requirement stated), **NOT TESTED** (in scope, not attempted in this audit; reason stated).

---

## Update — fixes applied after approval (2026-12-10)

The owner approved items 1–7 of section J. They were applied in separate commits after this audit, and the relevant checks were run again. Re-run evidence is in `qa-audit/2026-12-10/after-fixes/`. Sections A–K below still describe the audited commit `48447b0`.

| J # | Fix | Files | Re-check | Result |
|---|---|---|---|---|
| 1 | Token-detail action buttons wrap instead of overflowing | `src/components/market/token-detail.tsx` | crawl, 6 locales mobile | PASS, 0 overflow (`after-fixes/crawl.jsonl`) |
| 2 | Analytics grid gets `grid-cols-1` (column no longer grows with content). Long words in site page headings may wrap: the real cause of the `/ru/legal/privacy` 5 px overflow was the long Russian word in the `<h1>`, not the header | `analytics-view.tsx`, `site/prose.tsx`, 7 site pages | crawl, 16 routes × 6 locales mobile = 96 loads | PASS, 0 overflow, 0 page errors |
| 3 | Roadmap items are real `<li>` elements (`Reveal as="li"`). Tab triggers no longer emit a dangling `aria-controls` (inactive panels are not mounted; filter tab bars have no panel). Panels still use `aria-labelledby` | `landing/sections.tsx`, `ui/misc.tsx` | axe WCAG A/AA, 11 pages (local) | PASS, 0 violations (`after-fixes/a11y-axe.json`) |
| 4 | `ErrorState` shows "Not found" (translated) and no Retry button when the API answered 404. Used on the project, project-edit, token, vault and receipt detail pages | `ui/misc.tsx` + 5 components | screenshots en/fa mobile | PASS. The subtitle ("Project not found") comes from the server and is English-only (unchanged limitation) |
| 5 | `PATCH /api/admin/users/[id]` authenticates and checks permission before reading the body. No other mutating route had this order (scripted check of all handlers) | `src/app/api/admin/users/[id]/route.ts`; `scripts/gen-openapi.ts` (de-duplicate permission names) | `api-probe.ts` again; `admin-probe.ts` again | UNAUTH-017 and ADMINZ-017 now PASS (401/403). API probe 149 PASS / 1 FAIL (UNAUTH-051, by design) / 4 INFO. Admin 48/48 PASS |
| 6 | CSP adds `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'` (dev also `'unsafe-eval'`). Scripts can no longer load from other origins or `data:`. **Not done:** a nonce-based policy without `'unsafe-inline'`, because nonces force dynamic rendering of every page and bypass the static page cache that fixed the earlier 500/1102 errors. That needs a separate architectural approval | `next.config.ts`, `docs/SECURITY.md` | production build (`next build` + `next start`), 17 pages incl. opening the wallet modal | PASS, 0 CSP / eval / page errors (`after-fixes/csp-check.log`) |
| 7 | `overrides`: `effect` → 3.22.6 (fixes the ReDoS via prisma config), `jayson`'s `uuid` → 11.1.1 | `package.json`, `package-lock.json` | `npm audit --omit=dev` | 23 → **11** (7 moderate, **4 high**, 0 critical). The 4 highs are all `bigint-buffer` (via `@solana/spl-token` and `@sqds/multisig`); no patched version exists. The npm-suggested "fixes" are downgrades to very old majors (`spl-token` 0.1.8, `prisma` 6) and were not applied. `stream-json` (via `jayson`) is only used by jayson's server-side parser, which OZRAN does not run |

Also: `qa-audit/**` was added to the ESLint ignore list (the audit's helper scripts are CommonJS).

Full re-run after the fixes:

| Check | Result |
|---|---|
| tsc | 0 errors |
| eslint | 0 errors, 1 old warning |
| i18n | 0 problems |
| Vitest | 179 passed, 1 skipped |
| Playwright | 151 passed |
| `next build` | OK |

No Rust code changed, so the cargo tests were not re-run.

---

## Update 2 — remaining-work items 1–4 (2026-12-10)

Re-run evidence is in `qa-audit/2026-12-10/round2/`.

### 1. Home page speed and HTML size

- **Home page is now static.** It was rendered on every request only to show the fee treasury in the "Verify" section. That section now loads `/api/tokens/fees?network=mainnet` in the browser. The build output shows `/[locale]` as ● (prerendered) instead of ƒ (dynamic).
- **Translation messages are sent per route group.** Every page used to embed all of its locale's messages.
  - The root layout now sends only the shell namespaces.
  - `(site)`, `auth` and `app` each add their own subset (`src/i18n/client-messages.ts`).
  - Server components still read every message on the server.
- **Guard test.** `tests/unit/client-messages.test.ts` follows the import graph from each route group and fails if a client component uses a namespace that is not sent. A mutation check confirmed this: removing `wallet` from the site list made the test fail.

HTML size: production before vs. the new build (`round2/html-size.csv`, uncompressed bytes / gzip).

| Route | Before | After |
|---|---|---|
| `/` | 299,564 / 72,051 | 220,483 / 47,487 |
| `/fa` | 377,819 / 82,083 | 257,858 / 52,868 |
| `/ru` | 398,955 / 88,515 | 269,223 / 56,525 |
| `/fees` | 207,572 / 59,829 | 125,417 / 34,952 |
| `/docs` | 210,647 / 58,558 | 131,672 / 34,123 |
| `/ru/legal/privacy` | 304,538 / 75,672 | 174,946 / 42,508 |
| `/auth` | 180,722 / 55,442 | 43,259 / 11,728 |
| `/fa/app` | 288,140 / 69,047 | 237,850 / 56,569 |
| `/app/market` | 201,100 / 58,732 | 169,722 / 48,529 |

App pages still carry all non-server-only messages. Narrowing them per page would be a larger change.

Checks run on this item:

| Check | Result |
|---|---|
| Crawl: 46 routes × 6 locales mobile signed in + `en`/`fa` desktop signed out (368 loads) | 0 problems: no missing message, console or page error, overflow, raw key or 5xx (`round2/crawl.jsonl`) |
| Interaction check: wallet dialog, language menu, mobile menu, FAQ on public and sign-in pages, 6 locales, 2 viewports | 84 states, 0 errors, on the dev server and on the production build (`round2/interactions*.json`) |
| Production build (`next build` + `next start`) | 17 pages, 0 CSP / eval / page errors |

### 2. Firefox and WebKit

- **New workflow** `.github/workflows/browser-matrix.yml`. On every push and on demand it runs the Playwright suite against a production build with a throwaway Postgres:
  - in Firefox (130 tests);
  - in WebKit, the Safari engine: desktop Safari plus iPhone 13 (151 tests).
- **No impact on deploys.** It uses no secrets and does not gate the deploy.
- **Config.** `playwright.config.ts` enables the extra engines only when `E2E_BROWSERS` is set, so local runs are unchanged (this container has Chromium only).
- **First run (48486690198):**
  - Firefox: 130 passed.
  - WebKit: 148 passed, 3 failed, all test-harness issues rather than app bugs:
    - Two Phantom deep-link tests used `route.fulfill` with a 302, which WebKit does not support. The fake Phantom page now returns HTML that navigates back.
    - One test read the session with a `Secure` cookie on `http://localhost`. WebKit drops such cookies; production is https, so the flag stays. WebKit now runs against the dev server in CI.
- **Second run (48487763891, commit `7970f01`):** WebKit 151 passed (desktop Safari + iPhone 13), Firefox 130 passed.
- **Production after deploy 48486690319** (`round2/prod-after-deploy.csv`, median TTFB of 5 requests, warm): `/` 0.11 s, `/fa` 0.15 s (was 1.37 s), all served from the static cache (`x-opennext-cache: HIT`).
- **Verifiable build run 48486709713:** NO MATCH for both programs, as expected (see item 4).
  - launchpad: built `1ec1136d…` vs Devnet `24d540fd…`
  - vault: built `4e6eee4b…` vs Devnet `0551b1f5…`

### 3. Localized API errors

- **Server.** `Errors.notFound` now sends `details.resource`, and `Errors.rateLimited` sends `details.retryAfter`. The English messages are unchanged.
- **Client.** `ApiErrorLocalizer` registers a translator in `api()`. It translates generic errors by code in all 6 locales, so error cards and toasts both get it:
  - sign-in required, permission denied (default text only), not found per resource (18 resources), rate limited, invalid input, server error, unexpected response, and a new `NETWORK` code for failed requests.
  - Free-text messages written for a specific situation are left as they are.
- **404 detection.** The token detail page and the token scanner used to detect 404 by matching English text. They now use the status code.
- **Tests.** `tests/unit/api-error-i18n.test.ts` (4 tests). Browser check: fa / es / ru / zh not-found pages show the translated text.

### 4. Verifiable program build

`.github/workflows/verifiable-build.yml` now does the following, with no secrets and no transactions:

- builds **both** programs with `solana-verify` (pinned toolchain);
- checks `declare_id!`;
- reads the hash of the program deployed on Devnet (read-only RPC);
- writes MATCH / NO MATCH to the run summary.

Finding from this work:

- **Source matches the deployed commits.** Both Devnet programs were deployed from commits whose program source equals the current source:
  - launchpad: run 48371963024 at `40ab7f9`;
  - trading vault: run 48369887128 at `a54956c`. The workflow set `declare_id!` to the new ID in the job, which is what the code now contains.
- **The binaries are not reproducible.** They were built with `cargo build-sbf` and an unpinned `stable` Solana CLI, so a NO MATCH is expected and does not by itself indicate tampering.
- **To get a MATCH,** the next Devnet upgrade must deploy the `solana-verify` artifact. That needs approval, because it is a deploy and spends Devnet SOL.

**Resolved: redeploy from the verifiable build (approved), 2026-12-10**

- **First two launchpad attempts failed** (runs 48490612867 and 48491987632) with `invalid account data for instruction`.
  - They used the image pinned at the time, Solana 3.1.14 (platform-tools v1.52), whose ELF Devnet rejected on upgrade.
  - That build also warned that `Finalize`/`Sweep` exceed the 4096-byte stack limit by 8 bytes.
  - No program code changed. Launchpad programData was extended to fit.
  - Attempt 1 printed an ephemeral *buffer* recovery phrase in the CI log. It only controlled a temporary buffer whose authority is the deployer, and that buffer has since been closed (account no longer exists).
  - Since then, deploys use a `--buffer` keypair file and close leftover buffers.
- **Root cause:** the original deploys used the stable CLI, Solana 4.4.2 (platform-tools v1.57).
  - Run 48493597599 rebuilt with the 4.4.2 image. Both hashes **MATCH** Devnet, with no stack warnings.
  - `Cargo.toml` now pins `solana = "4.4.2"`, and every workflow passes that image explicitly (`--base-image`; solana-verify has no built-in 4.4.2 entry).
- **Redeploy from the verifiable build at `866feaa`:**

| Program | Run | Signature (finalized, err null) | Slot | Hash (built = on-chain) |
|---|---|---|---|---|
| Launchpad `9Zi8ZDHr…XMW3` | 48495606450 | `2AXRS5sSvyaqBP1E42KiiqKDqKsECkqzR7tZsJVVdmVEeNabsBQn5tN6YeZQCCDzx92GkK4ja6yGamKMA86JxQ8u` | 531468939 | `24d540fd90daeceea8a37dc07359902ba397edd6660fa116502e0e027a25a3f8` |
| Trading vault `5PTATNYp…2kAg` | 48495604638 | `LC9rykgtMjedKtDjDn2KLgdUi1HCdC5TRo8KumC8r2Hbmm1c1vi2M4UhXgL5jVi8sCeNjH8QjN2b2sczFqTnjx7` | 531469023 | `0551b1f586318b2b2163bcf87913c369f9eb485289272de95ba77f7f71862f48` |

- The independent `verifiable-build.yml` run 48495608583 reports **MATCH for both**.
- The redeploy was byte-identical to what was already live, so on-chain behaviour did not change.
- **Limitation:** this proves Devnet bytecode = source. It is **not** a security audit and says nothing about Mainnet.

---

## Update 3 — Devnet items 6–8 (2026-12-10)

All runs below are real Devnet transactions, paid in Devnet SOL. Nothing touched Mainnet.

### 6. Launchpad hardening

- **New program tests** in `programs/ozran-launchpad/tests/sale.rs`, 4 tests (20 program tests in total; with 8 unit and 1 layout test, 29 pass):
  - **Account substitution matrix.** For each of the 9 instructions, every non-signer account is replaced, one at a time, by 23 look-alikes:
    - the other sale's accounts;
    - the attacker's and the victim's own accounts and records;
    - token accounts owned by the sale PDA that are not its vaults;
    - another mint, a missing account, and the wrong program.

    There are **1,542 attempts** in total, and each must be refused by the program itself; a transport error does not count.
    The unchanged instruction must then succeed, and the victim and the other sale must be untouched.
    The checks run through simulation, so a failure caused by test infrastructure cannot pass as a refusal.
  - **Exact time boundaries:** start, end, finalize, refund and cancel at ±1 s, and the cliff and linear vesting at the exact second.
  - **Repeats inside one transaction:** double finalize, claim, refund and reclaim each roll back the whole transaction; contributions above the per-wallet limit are all-or-nothing; `u64::MAX` and 0 fail cleanly.
- **Devnet e2e** (run [48502884950](https://github.com/shahrozrzm/OZRAN/actions/runs/48502884950)): 25 PASS, 0 FAIL.
  - Six account-swap attacks by a throwaway attacker key were refused by the program's real (SBF) code:
    - contribute through another record: `ConstraintSeeds`;
    - finalize to the attacker as treasury: `ConstraintHasOne`;
    - claim through another record: `ConstraintSeeds`;
    - sweep to the attacker as creator: `ConstraintAddress`;
    - refund through another record: `ConstraintSeeds`;
    - reclaim by a stranger: `Unauthorized`.
  - The attacker spent nothing.
  - The "stranger cannot cancel" check now requires `Unauthorized`; before, it accepted any error.
- No bug was found in the program.
- Remaining gap: the per-sale guardian cannot give up its pause right (there is no `renounce_guardian` instruction). Adding one changes the program and its audit scope, so it waits for your decision.

### 7. Token creation proof through the server verifiers

Run [48503564539](https://github.com/shahrozrzm/OZRAN/actions/runs/48503564539): 51 PASS, 0 FAIL, for SPL and Token-2022.
The run created, minted more, made immutable and revoked; it also ran the API's own verifiers on these real transactions:

- `verifyTokenCreation` confirms each creation and the 0.05 SOL fee. It rejects the same transaction claimed with:
  - another wallet;
  - a different supply;
  - a different treasury;
  - a higher fee;
  - a revoked authority that was not revoked;
  - a different URI.
- `checkMintMore` accepts the real mint and rejects a different amount, another user's wallets and another token.
- `readMintState` sees "immutable" and "mint authority revoked".

The first attempt (run 48503335311) hit the public RPC's rate limit after four transactions. The script now paces and retries its reads.

### 8. Live run of the server copy-trading executor

Run [48505952288](https://github.com/shahrozrzm/OZRAN/actions/runs/48505952288): 15 PASS, 0 FAIL. Details are in `docs/AUTO_SELL_PLAN.md` (S7 part 2) and `docs/EVIDENCE.md`.

The production code path copied a real leader's buy and sell into the trading vault, then passed four more checks: replay (database and on-chain), pause, revoke and owner withdrawal.

Earlier attempts failed, and their causes were fixed:

- 48504078953: the public RPC's rate limit; the script now retries.
- 48504400231: ran a previous commit.
- 48504731164: found **bug 1**.
- 48505277653: found **bug 2**.

**Bugs fixed (server):**

- **Bug 1:** a stopped automation lost its "Stopped: …" reason. Fixed in `src/lib/swig/executor.ts`; tested in `tests/integration/copy-automation-stop.db.test.ts`.
- **Bug 2:** a transient RPC error used up a leader's signal as FAILED, so an exit was never copied. Fixed in `src/lib/vault/executor.ts`; tested in `tests/integration/vault-executor-retry.db.test.ts` (fails without the fix).

**Tests after these changes:** tsc 0 errors; eslint 0 errors (1 old warning); Vitest 192 passed, 1 skipped; cargo launchpad 29 passed.

---

## Update 4 — item 15, shared rate limiting, upload storage (2026-12-10)

| Item | Change | Files | Check | Result |
|---|---|---|---|---|
| 15. `bigint-buffer` (4 high advisories) | Replaced the package with a vendored copy of its own pure-JS fallback (`1.1.5-ozran.1`). It has no native addon, so the vulnerable native `toBigIntLE` is gone. Wired in with a direct `file:` dependency plus an `overrides` entry, so `@solana/spl-token` and `@sqds/multisig` resolve to it | `vendor/bigint-buffer/*`, `package.json`, `package-lock.json`, `tests/unit/bigint-buffer.test.ts`, `tests/fixtures/bigint-buffer-1.1.5.json` | 400 conversions recorded from the original package must match; u64 round-trip through `buffer-layout-utils`; a real devnet mint decoded through spl-token (supply 1000000500, correct); `npm audit` | PASS; `npm audit`: 11 moderate, **0 high** |
| Shared rate limiting (gap F/§7) | The limiter was in memory per Worker instance, so N instances allowed N × the limit. Now stage 1 stays in memory and stage 2 is one atomic upsert in the new Postgres table `RateLimitBucket`. High-volume read prefixes stay per instance; auth, uploads, project creation, swap/DCA/limit building, push, `rpc-send`, `rpc-gpa`, scanners and error reports are shared. If the database fails, the per-instance limit still applies. `enforceRateLimit` is now async; every call site awaits it | `src/lib/server/rate-limit.ts`, `prisma/schema.prisma`, `prisma/migrations/20261210084215_rate_limit_bucket/`, 41 call sites in `src/app/api/**`, `tests/integration/rate-limit-shared.db.test.ts`, `docs/SECURITY.md` | new DB test: 5 requests on 5 "instances" with limit 3 → 200,200,200,429,429; 20 concurrent hits with limit 10 → exactly 10 allowed; window rollover; read prefixes write no rows. Mutation check: with stage 2 removed, the first test fails | PASS |
| Upload storage | Production (Cloudflare) uses `STORAGE_DRIVER=db`: images as rows in Postgres, which survive redeploys. Its driver had no test against a real database; added one | `tests/integration/storage-db.db.test.ts` | exact bytes round-trip (incl. a 2 MB image), content type and size stored, missing name → null, a duplicate name is refused and the first image is kept, unsafe names refused | PASS (5/5). **S3 driver against a real S3 server: still not run.** Running a local S3 server (MinIO binary, moto) was blocked in this session, so the S3 test stays skipped; the S3 driver is covered only by the fake-endpoint unit tests. Production does not use it |

**Limitation:** an application limiter cannot absorb a volumetric flood; edge (WAF) limits are still recommended. The migration only adds a table.

**Tests after these changes:** tsc 0 errors; eslint 0 errors; Vitest 36 files, 206 passed, 1 skipped (the live S3 test); `npm run build` OK.

---

## Update 5 — Mainnet readiness phase (2026-12-10, code commit `da0e780`)

The final readiness review is in `docs/MAINNET_READINESS_REPORT.md`. Its §1.6 lists which earlier findings are resolved
and which are still open. Supporting docs:

- `docs/AUDIT_PACKAGE.md`;
- `docs/MANUAL_VERIFICATION.md`;
- `docs/OPERATIONS.md`;
- `docs/ENVIRONMENT.md`;
- the Squads plan in `docs/MAINNET_DEPLOYMENT.md` §3a.

Fixed in this phase:

- the browser crash in pool creation, vaults and tx checks (`b32644e`);
- the 0.3 % OZRAN fee on pool trades, with receipts (`f6e78c8`);
- fee status reasons (`6da7068`);
- the admin fee dialog keeping stale values when the scope changes (`da0e780`).

## A. Executive summary

| Area | Result | Evidence |
|---|---|---|
| Type check (`tsc`) | PASS, 0 errors | `logs/tsc.log` |
| Lint (`eslint`) | PASS, 0 errors, 1 old warning | `logs/eslint.log` |
| i18n completeness (6 locales, 2580 keys) | PASS, 0 problems | `logs/i18n.log` |
| Unit + integration tests (Vitest) | PASS: 179 passed, 1 skipped (S3 round-trip, needs a real S3 server) | `logs/vitest.log` |
| Smart-contract tests (cargo + LiteSVM) | PASS: 46 passed, 0 failed | `contracts/cargo-test.log` |
| End-to-end browser tests (Playwright, Chromium) | PASS: 151 passed | `playwright-report/index.html`, `logs/playwright.log` |
| Page crawl: 46 routes × locales × viewports × signed in/out = 414 page loads | 400 PASS, 14 FAIL (all layout/dev-warning; no crash, no 5xx) | `tables/pages.md`, `logs/crawl-local.jsonl`, `screenshots/` |
| API + security probes (local) | 147 PASS, 3 FAIL, 4 INFO of 154 | `tables/api-results.md`, `api/api-results.json` |
| Admin role matrix + admin writes (local) | 48 / 48 PASS | `tables/admin-results.md`, `api/admin-results*.json` |
| UI flows (RTL, locale/theme persistence, keyboard, Ctrl+K, deep links) | 9 / 9 PASS | `logs/ui-flows.json` |
| Accessibility (axe, WCAG A/AA) | 2 issue types on 3 pages (1 serious, 1 critical) | `logs/a11y-axe.json`, `logs/a11y-detail.txt` |
| Devnet on-chain evidence (32 signatures in docs) | 32 / 32 found, finalized, no error | `devnet/signature-status.json` |
| Production health / headers / speed (read-only) | Healthy; all services operational; security headers present | `logs/prod-headers.txt`, `logs/prod-timings.csv`, `logs/prod-browser-perf.jsonl` |
| Dependency audit (`npm audit --omit=dev`) | 23 advisories: 0 critical, 7 high, 16 moderate | `logs/npm-audit.json` |
| DB migrations vs schema | PASS: 13 migrations applied, no drift | `logs/prisma-migrate.log` |
| Firefox / Edge / Safari | BLOCKED (only Chromium is installed in the test container) | — |
| Real Google login, real Phantom (desktop + mobile) | BLOCKED (needs a human with a real account / extension / phone) | — |
| Copy-trading server executor live run | BLOCKED (needs executor key + devnet config) | — |
| Mainnet | Not tested by rule. **Nothing is Mainnet-ready by evidence.** | — |

**Bottom line:** on Devnet the platform works end to end, with strong access control and no critical or high application bug found. The defects found are layout overflows on some mobile locales, two accessibility markup errors, a validation-before-authorization ordering in one admin endpoint, a CSP without `script-src`, and dependency advisories. Mainnet is **not** ready: there are no independent audits, one hot key holds the program upgrade authority, and no Mainnet transaction evidence exists (by design).

---

## B. Page-by-page results

**Method.** `page-crawl.cjs` (Playwright, Chromium) against the local dev server, in 3 runs:

1. `en`, desktop 1440×900 + tablet 820×1180 + mobile 390×844, signed in, with screenshots.
2. `en`, desktop, signed out.
3. `fa`, `ru`, `zh`, `es`, `ar`, mobile, signed in.

The crawler records HTTP status, load/idle time, console errors, uncaught page errors, failed requests, broken images, raw i18n keys, horizontal overflow, `<h1>`, `dir`/`lang` and the sign-in prompt.

Timings are from a **dev** server (not optimized), so they are comparable to each other but not to production. Production timings are in section G.

Full table: `tables/pages.md`. Summary of every FAIL:

| Route | Where | Issue | Severity |
|---|---|---|---|
| `/app/market/[mint]` (token detail) | `ru`, `es` mobile | Action-button row (`div.flex.gap-2`) is 97–128 px wider than the screen; the last button is cut off (`screenshots/in_mobile_es_app_market_So111…112.jpg`) | Medium (UX) |
| `/app/analytics` | `zh` (76 px), `es` (63 px) mobile; `en`, `ru` 1 px | A stat card header (`div.flex.items-start.justify-between`) overflows with longer translated labels | Low–Medium |
| `/legal/privacy` | `ru` mobile | Site header row overflows by 5 px | Low |
| `/no-such-page` | all 9 runs | Dev-only React warning "Encountered a script tag while rendering React component". It comes from the inline boot scripts in the layout, is not shown in production builds, and the 404 page itself renders correctly | Info |

Other observations:

- Pages with a non-existent id (`/app/launchpad/nonexistent-id`, `…/edit`, `/app/receipts/…`, `/app/tokens/…`, `/app/vaults/…`) return 200 and show an error card: "Something went wrong — Project not found — Retry" (`screenshots/in_desktop_en_app_launchpad_nonexistent-id.jpg`). This works, but the wording "Something went wrong" and the Retry button are misleading for a plain not-found. Low (UX).
- Signed out: all 24 private `/app/*` routes show a sign-in prompt and leak no data (`tables/gating.md`). The API layer enforces the same (section D).
- RTL: `fa` and `ar` render with `dir="rtl"` and the right `lang` (crawl + `logs/ui-flows.json`).
- No raw i18n keys, broken images or uncaught page errors were found on any of the 414 loads.

---

## C. Feature-by-feature results

| Feature | What was executed | Result | Evidence |
|---|---|---|---|
| Wallet sign-in (challenge → ed25519 signature → session) | Valid login; replay; wrong message; wrong key; bad address; cookie flags; forged cookie; logout revokes server-side | PASS (10/10) | `tables/api-results.md` AUTH-01…10 |
| Google sign-in | Production start: 307 to Google with PKCE + `state`; cookie `Secure; HttpOnly; SameSite=lax`. Forged callback → `/auth?error=oauth_state` and no session | PASS (start + rejection). **Full login BLOCKED**: needs a real Google account in a browser | `logs/prod-headers.txt`, AUTH-11/12 |
| Phantom (extension / mobile deep link) | Wallet flow covered by Playwright with an injected test wallet | PASS (simulated). **Real extension + mobile Phantom BLOCKED**: needs a human device | `playwright-report/` |
| Sessions management | List shows no token fields; user B cannot revoke user A's session | PASS | IDOR-* |
| Profile / settings / preferences | Validation (long name, bad username, `javascript:` URL → 400); theme/style/motion/locale persist; restricted user cannot edit (403) | PASS | VAL-*, `logs/ui-flows.json`, ADM-* |
| Watchlists, price alerts, watched wallets, follows | Create/read/delete; IDOR by second user refused | PASS | IDOR-* |
| Notifications + web push | Endpoints auth-gated; subscription stored | PASS (API). **Delivery to a real device BLOCKED**: needs a real browser push endpoint | api results |
| Market data (CoinGecko, Jupiter, DexScreener, GeckoTerminal/Birdeye, Helius) | Live calls on production; no `Math.random` or hard-coded prices in source; edge cache with stale fallback | PASS | `logs/prod-timings.csv`, `/api/status` |
| Token scanner / wallet scanner | Pages load in 6 locales; API returns live data | PASS | crawl, api |
| Token Creator (SPL / Token-2022, metadata, mint more, authorities) | 13 integration tests; devnet run 48419444410: 25 PASS, all signatures re-verified finalized | PASS (Devnet) | `logs/vitest.log`, `devnet/signature-status.json` |
| Uploads (logo/images) | SVG with script, fake PNG, 12 MB, anonymous, path traversal: all refused | PASS | UPL-* |
| Swap / quote (Jupiter) | Quote 200 from Jupiter; swap on devnet refused with a clear message (Jupiter is Mainnet-only) | PASS / INFO | TRADE-* |
| Limit orders / DCA | Pages + API gating | PASS (gating). Live order NOT TESTED (Jupiter Mainnet-only) | crawl, api |
| Copy trading (follow, paper mode, signals, automation) | Unit + DB integration (duplicate-execution claim, expiry, vault path); swig-automation 8 + swig-cpmm 1 tests | PASS (tests). **Live server-executor run on Devnet BLOCKED**: needs `COPY_AUTOMATION_NETWORKS=devnet`, `SWIG_EXECUTOR_KEY` (GitHub secret), a funded executor and a devnet leader | `logs/vitest.log` |
| Trading vault (program) | 21 cargo tests (pause, revoke, policy limits, replay, withdraw); devnet smoke run 48373904937 (buy/sell) | PASS (program, Devnet) | `contracts/cargo-test.log`, `docs/EVIDENCE.md` |
| Auto-sell (take-profit / stop-loss) | Unit + integration tests from Phase 5b | PASS (tests); live executor run BLOCKED (same as copy trading) | `logs/vitest.log` |
| Launchpad (create, review, sale, contribute, finalize, claim, refund, sweep) | 24 cargo tests; devnet e2e run 48420568256: 18 PASS; IDOR on drafts refused; tokenomics ≠ 100 % → 400; public list shows only APPROVED projects | PASS (Devnet). Real-money sales stay **disabled** by rule (no audit) | `contracts/`, `devnet/`, IDOR-* |
| Admin panel (Super Admin / Moderator / Finance) | Full role matrix + writes + audit log | PASS (48/48), with 1 Low finding (section F) | `tables/admin-results.md` |
| Fees, receipts, revenue, CSV | Role-gated; receipts per user | PASS | ADM-*, IDOR-* |
| Status page / platform stats | Production `/api/status`: all services operational; stats are DB counts | PASS | `logs/prod-headers.txt` |
| Command palette, keyboard, focus ring | Ctrl+K opens, Esc closes; Tab order 12/12 with visible focus | PASS | `logs/ui-flows-tab-order.json` |
| Email (Resend) | — | **BLOCKED**: `RESEND_API_KEY` is not configured | — |
| S3 storage driver | — | **BLOCKED**: needs a real S3 endpoint (production uses `STORAGE_DRIVER=db`) | vitest skipped test |

---

## D. API results

105 API route files with 130 handlers were inventoried (`inventory/inventory.json`, auth class per endpoint in `inventory/api-auth.txt`).

Probe results (local server, `api-probe.ts` + `api-probe-extra.ts` + `admin-probe.ts`):

| Group | Checks | PASS | FAIL | INFO |
|---|---|---|---|---|
| Auth (wallet + Google) | 12 | 11 | 0 | 1 |
| Unauthenticated access to every non-public handler | 82 | 80 | 2 | 0 |
| Ordinary user → admin handlers | 18 | 17 | 1 | 0 |
| CSRF (foreign Origin, cross-site fetch, no Origin) | 3 | 2 | 0 | 1 |
| Validation | 5 | 5 | 0 | 0 |
| Error hygiene + data exposure | 2 | 2 | 0 | 0 |
| SQL injection payloads | 2 | 2 | 0 | 0 |
| IDOR (two users) | 16 | 16 | 0 | 0 |
| Uploads | 5 | 5 | 0 | 0 |
| RPC proxy + SSRF | 3 | 3 | 0 | 0 |
| Cron without key | 1 | 1 | 0 | 0 |
| Rate limits | 2 | 2 | 0 | 0 |
| Trading quote/swap | 2 | 1 | 0 | 1 |
| XSS storage | 1 | 0 | 0 | 1 |
| **Total `api-probe.ts`** | **154** | **147** | **3** | **4** |
| Admin role matrix + writes (`admin-probe.ts`) | 48 | 48 | 0 | 0 |

The 3 FAILs, analysed:

1. **UNAUTH-051 `GET /api/projects` → 200 without a session.** By design: it is the public list of **approved** projects only. A draft does not appear and cannot be read anonymously (verified). → Not a defect; the probe's expectation was wrong.
2. **UNAUTH-017 / ADMINZ-017 `PATCH /api/admin/users/[id]` → 400 instead of 401/403.** The body is validated **before** the permission check, so an invalid body gets 400. With a valid body: anonymous → 401, ordinary user → 403, self-escalation → 403. → **Low** finding: it lets an unauthenticated caller learn the body schema. Fix proposed (F-04).

The 4 INFOs:

- Local Google is not configured, so the probe got a clear error.
- A non-browser client with no `Origin` and no `Sec-Fetch-Site` passes the CSRF check (browsers always send one of the two cross-site).
- `displayName` stores `<img onerror>` as text; it is rendered escaped on profile, app shell and settings, and nothing executed.
- The Jupiter quote works locally.

---

## E. Blockchain results (Devnet only)

| Item | Result | Evidence |
|---|---|---|
| Launchpad program `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3` | Deployed on Devnet (programData `J1Q3…xEK`, slot 531272057). Not deployed on Mainnet (checked) | `devnet/programs.txt` |
| Trading vault program `5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg` | Deployed on Devnet (programData `GnzdH1…WYmX`, slot 531269627). Not on Mainnet | `devnet/programs.txt` |
| Upgrade authority | Both: `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK` — **one single key** | `devnet/programs.txt` |
| Program IDs used by the frontend | Match the deployed programs | source + `devnet/programs.txt` |
| Contract tests | 46 / 46 PASS: launchpad 8 unit + 1 layout + 16 sale; vault 7 unit + 7 cpmm + 7 vault | `contracts/cargo-test.log` |
| Devnet transactions in the docs (token run 48419444410, launchpad run 48420568256, vault smoke 48373904937, auto-sell) | 32 / 32 signatures found, `finalized`, `err: null` | `devnet/signature-status.json` |
| Deployed bytecode = source build | PASS (after the audit): `solana-verify` 4.4.2 build MATCHES both Devnet programs; run 48495608583 | Update 2, item 4 |
| New Devnet transactions in this audit | None. The audit decided to spend no SOL and re-verify only | — |

---

## F. Security findings by severity

No **Critical** or **High** application vulnerability was found. Probes that came back clean:

- authentication bypass;
- privilege escalation;
- IDOR;
- SQL injection;
- stored XSS execution;
- SSRF through the RPC proxy;
- upload abuse;
- cron abuse;
- replay of sign-in;
- secrets in responses.

| ID | Severity | Finding | Evidence | Proposed fix (awaiting approval) |
|---|---|---|---|---|
| F-01 | **High (pre-Mainnet blocker)** | Both programs' upgrade authority is a single hot key. Whoever holds it can replace program logic and drain vaults/sales | `devnet/programs.txt` | Move upgrade authority to a Squads multisig (or make immutable) before any Mainnet deploy |
| F-02 | **High (pre-Mainnet blocker)** | No independent security audit of the two Anchor programs or the executor/automation path | — | External audit before real-money launchpad sales or vault usage (already a project rule) |
| F-03 | **High (dependency)** | `npm audit`: 7 high advisories. Most relevant: `bigint-buffer` (via `@solana/spl-token`: buffer overflow in `toBigIntLE`); `prisma`/`effect` ReDoS; `@sqds/multisig` chain. 16 moderate | `logs/npm-audit.json` | Upgrade where a fixed version exists; for `bigint-buffer`, confirm no untrusted-length input reaches it; track the rest |
| F-04 | Low | `PATCH /api/admin/users/[id]` validates the body before checking permission (400 instead of 401/403) | UNAUTH-017, ADMINZ-017 | Call `requirePermission` before parsing the body |
| F-05 | Medium | CSP sets `frame-ancestors`, `base-uri`, `object-src`, `form-action`, but has no `script-src`/`default-src`, so it gives no XSS protection for scripts | `logs/prod-headers.txt` | Add a nonce-based `script-src` (start in `Content-Security-Policy-Report-Only`) |
| F-06 | Info | CSRF check allows requests with no `Origin` and no `Sec-Fetch-Site`. Safe for browsers (SameSite=Lax cookie + browsers always send one) | CSRF-03 | Optional: require `Origin` on cookie-authenticated writes |
| F-07 | Info | HTML-looking `displayName` is stored raw (rendered as text; React escapes it) | XSS-01 | Optional: strip `<`/`>` at input |
| F-08 | Info | Several production settings are not set: `PLATFORM_FEE_TREASURY`, `RESEND_API_KEY`, `S3_*`, `SWIG_EXECUTOR_KEY`, `LEGAL_ENTITY_*`. Wrangler secrets persist, so "not pushed in the last deploy" ≠ "absent" | deploy log | Decide which are needed; set via GitHub secrets only |

Verified good:

- security headers (HSTS preload, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy);
- HttpOnly + SameSite cookies, with `Secure` on production;
- PKCE + state for Google;
- server-side session revoke;
- suspended user's session stops working;
- admin actions and denied attempts audited;
- no private keys or seed phrases handled anywhere in the browser or backend.

---

## G. Performance and compatibility

**Production, read-only.** curl, median of 5 samples, all HTTP 200 (`logs/prod-timings.csv`).

Pages:

| Route | TTFB |
|---|---|
| `/` | 293 ms |
| `/fa` | **1365 ms** (home is rendered dynamically) |
| `/fa/app` | 208 ms |
| market | 251 ms |
| create | 181 ms |
| launchpad | 228 ms |
| docs | 179 ms |
| fees | 471 ms |

API:

| Endpoint | TTFB |
|---|---|
| `/api/status` | 607 ms |
| network | 141 ms |
| tokens | 200 ms |
| search | 175 ms |
| stats | 231 ms |
| fees | 222 ms |

HTML documents are 280–380 KB each.

**Browser, Chromium** (`logs/prod-browser-perf.jsonl`):

| Viewport | LCP, home `/fa` | LCP, app pages |
|---|---|---|
| Desktop | 2.58 s | 0.66–1.24 s |
| Mobile | 2.21 s | 0.68–1.04 s |

- JS heap: 15–18 MB.
- Requests per page: 63–100.
- Transfer size not measurable (responses are streamed without `content-length`).

**Compatibility:**

- Chromium desktop, tablet and mobile: PASS.
- RTL (`fa`, `ar`): PASS.
- 6 locales: PASS, apart from the overflows in section B.
- Firefox, Edge, Safari/iOS: **BLOCKED**. Only Chromium is installed in the container, and installing other browsers is not allowed here. Run the same Playwright suite on a machine or CI job with those browsers.

**Accessibility** (axe, WCAG 2.1 A/AA, `logs/a11y-detail.txt`):

- Home `/en`, `/fa` (serious): the roadmap `<ol>` has `<div>` children instead of `<li>`.
- `/en/app/market`, `/en/app/settings` (critical): Radix Tabs `aria-controls` points at tab panels that are not mounted.
- Other scanned pages: no violations.

---

## H. Missing coverage

The full list is in `qa-audit/2026-12-10/MISSING_COVERAGE.md`. Short version:

- **BLOCKED (needs outside resources):**
  - Firefox, Edge and Safari;
  - real Google login;
  - real Phantom extension and mobile Phantom;
  - push to a real device;
  - email (Resend);
  - S3 driver;
  - copy-trading / auto-sell server-executor live run on Devnet;
  - verifiable program build;
  - Mainnet (forbidden by rule).
- **NOT TESTED (possible next round):**
  - load/stress test;
  - concurrency against production Postgres (only local + DB integration tests);
  - visual regression baseline;
  - screen-reader walkthrough;
  - limit/DCA live orders (Jupiter Mainnet-only);
  - cron jobs fired on production (checked only that they refuse calls without the key).

---

## I. Mainnet readiness per subsystem

"Ready" requires evidence from successful transactions. None exist on Mainnet, by rule.

| Subsystem | Devnet evidence | Mainnet status | What is missing |
|---|---|---|---|
| Website, auth, profile, market data | Production live, all checks PASS | Operational on production URL (read-only data from Mainnet APIs) | Fix the findings in B/F/G; real-browser matrix |
| Token Creator | 25 PASS devnet run, signatures finalized | **Not proven on Mainnet** | One supervised Mainnet token creation (M-test), fee treasury set |
| Swap / limit / DCA (Jupiter) | Quote PASS; Jupiter is Mainnet-only | **Not proven** | Supervised small Mainnet swap with explicit approval |
| Copy trading / auto-sell executor | Tests PASS; live server executor run on Devnet 15/15 PASS (run 48505952288, after audit) | **Not ready** | Executor switched on by the operator, audit |
| Trading vault program | 21 tests + smoke run | **Not ready** | Audit (F-02), multisig authority (F-01), Mainnet deploy approval |
| Launchpad program | 24 tests + 18 PASS e2e | **Not ready** (real-money sales disabled by rule) | Audit, multisig, legal entity config, approval |
| Admin / fees / receipts | 48/48 PASS | Ready to operate, depending on the above | `PLATFORM_FEE_TREASURY` set |

---

## J. Remaining work

| # | Item | Type | Size | Needs approval |
|---|---|---|---|---|
| 1 | Fix token-detail action row overflow (ru/es mobile) | UI fix | S | Yes (code change) |
| 2 | Fix analytics card overflow (zh/es mobile) and privacy header 5 px (ru) | UI fix | S | Yes |
| 3 | Roadmap `<ol>` → `<li>` children; Radix tabs `aria-controls` (force-mount or drop the attribute) | A11y fix | S | Yes |
| 4 | Not-found wording for unknown ids (no "Something went wrong"/Retry) | UX fix | S | Yes |
| 5 | Admin PATCH: permission before body validation (F-04) | Security fix | XS | Yes |
| 6 | CSP `script-src` with nonces, report-only first (F-05) | Security hardening | M | Yes |
| 7 | Dependency upgrades for npm audit highs (F-03) | Maintenance | M | Yes |
| 8 | Cache or statically render the home page (TTFB 1.4 s) and trim HTML size | Performance | M | Yes (architecture-adjacent) |
| 9 | Upgrade authority → Squads multisig (F-01) | Ops / security | M | Yes |
| 10 | Independent audit of both programs + executor (F-02) | External | L | Yes |
| 11 | Live Devnet copy-trading executor run | Evidence | S | Yes + secrets |
| 12 | Cross-browser run (Firefox, WebKit) in CI | Test infra | S | Yes |
| 13 | Manual checks: real Google login, Phantom desktop + mobile, push on a phone | Manual test | S | Done by you |

---

## K. Final recommendation

1. **Is the site working?** Yes on Devnet and for read-only production data. 414 page loads, 151 E2E tests, 179 unit/integration tests, 46 contract tests and 202 API/admin checks were executed, with the failures listed above.
2. **Are there critical bugs?** No critical application bug was found. There are two pre-Mainnet blockers: the single-key upgrade authority and the missing audit.
3. **Is it secure enough for real users on Devnet?** Yes. Access control, IDOR, CSRF, replay, upload and SSRF probes passed.
4. **Is it ready for Mainnet?** **No.** There is no Mainnet transaction evidence, no audit and no multisig.
5. **What must be fixed first?** Items 1–5 (small, low-risk), then 6–7.
6. **What is blocked and needs you?** A real Google account and Phantom wallet test; executor secrets for the live copy-trading run; a browser matrix machine/CI; the audit vendor.
7. **Can real-money Launchpad sales be enabled?** **No**, not before the independent audit (project rule).
8. **What is the next step?** Approve the fix list (section J items 1–7), then re-run this audit's scripts to confirm. Then plan the multisig + audit track before any Mainnet discussion.

---

## Appendix — Page table (from `tables/pages.md`)

| # | Route | Runs (locale/viewport/auth) | Result | HTTP | Worst load→idle (dev server) | h1 (en desktop) | Issues |
|---|---|---|---|---|---|---|---|
| P-01 | `/` | 9 | PASS | 200 | 2358 ms | BUILD. LAUNCH. ANALYZE. MANAGE.  | — |
| P-02 | `/about` | 9 | PASS | 200 | 1198 ms | About OZRAN | — |
| P-03 | `/app` | 9 | PASS | 200 | 2226 ms | Welcome back | — |
| P-04 | `/app/admin` | 9 | PASS | 200 | 1346 ms | Admin Control Center | — |
| P-05 | `/app/analytics` | 9 | FAIL | 200 | 1597 ms | Analytics | horizontal overflow 63px; horizontal overflow 76px |
| P-06 | `/app/create` | 9 | PASS | 200 | 1593 ms | Create a token | — |
| P-07 | `/app/launchpad` | 9 | PASS | 200 | 1646 ms | Launchpad | — |
| P-08 | `/app/launchpad/liquidity` | 9 | PASS | 200 | 2908 ms | Liquidity | — |
| P-09 | `/app/launchpad/mine` | 9 | PASS | 200 | 2680 ms | My projects | — |
| P-10 | `/app/launchpad/new` | 9 | PASS | 200 | 6959 ms | Submit a project | — |
| P-11 | `/app/launchpad/nonexistent-id` | 9 | PASS | 200 | 1710 ms | — | — |
| P-12 | `/app/launchpad/nonexistent-id/edit` | 9 | PASS | 200 | 2889 ms | Edit project | — |
| P-13 | `/app/market` | 9 | PASS | 200 | 2862 ms | Market Data | — |
| P-14 | `/app/market/So11111111111111111111111111111111111111112` | 9 | FAIL | 200 | 5609 ms | Wrapped SOL | horizontal overflow 128px; horizontal overflow 97px |
| P-15 | `/app/notifications` | 9 | PASS | 200 | 2378 ms | Notifications | — |
| P-16 | `/app/portfolio` | 9 | PASS | 200 | 1610 ms | Portfolio | — |
| P-17 | `/app/profile` | 9 | PASS | 200 | 1798 ms | Profile | — |
| P-18 | `/app/receipts` | 9 | PASS | 200 | 1346 ms | Receipts | — |
| P-19 | `/app/receipts/nonexistent-id` | 9 | PASS | 200 | 1467 ms | — | — |
| P-20 | `/app/scanner/token` | 9 | PASS | 200 | 1524 ms | Token Scanner | — |
| P-21 | `/app/scanner/wallet` | 9 | PASS | 200 | 1445 ms | Wallet Scanner | — |
| P-22 | `/app/settings` | 9 | PASS | 200 | 1627 ms | Settings | — |
| P-23 | `/app/tokens` | 9 | PASS | 200 | 1781 ms | My tokens | — |
| P-24 | `/app/tokens/nonexistent-id` | 9 | PASS | 200 | 2822 ms | — | — |
| P-25 | `/app/trade` | 9 | PASS | 200 | 1842 ms | Swap | — |
| P-26 | `/app/trade/copy` | 9 | PASS | 200 | 1796 ms | Copy trading | — |
| P-27 | `/app/trade/dca` | 9 | PASS | 200 | 1682 ms | Recurring buy (DCA) | — |
| P-28 | `/app/trade/history` | 9 | PASS | 200 | 2842 ms | Trade history | — |
| P-29 | `/app/trade/limit` | 9 | PASS | 200 | 1553 ms | Limit orders | — |
| P-30 | `/app/vaults` | 9 | PASS | 200 | 1506 ms | Vaults | — |
| P-31 | `/app/vaults/nonexistent-id` | 9 | PASS | 200 | 3548 ms | — | — |
| P-32 | `/app/watchlists` | 9 | PASS | 200 | 1499 ms | Watchlists | — |
| P-33 | `/auth` | 9 | PASS | 200 | 1234 ms | Welcome back | — |
| P-34 | `/auth/phantom` | 9 | PASS | 200 | 1797 ms | — | — |
| P-35 | `/contact` | 9 | PASS | 200 | 1411 ms | Contact | — |
| P-36 | `/docs` | 9 | PASS | 200 | 1501 ms | Documentation | — |
| P-37 | `/docs/getting-started` | 9 | PASS | 200 | 1372 ms | Getting started | — |
| P-38 | `/faq` | 9 | PASS | 200 | 1277 ms | Frequently asked questions | — |
| P-39 | `/fees` | 9 | PASS | 200 | 1317 ms | Platform fees | — |
| P-40 | `/legal/privacy` | 9 | FAIL | 200 | 1061 ms | Privacy Policy | horizontal overflow 5px |
| P-41 | `/legal/terms` | 9 | PASS | 200 | 1154 ms | Terms of Service | — |
| P-42 | `/no-such-page` | 9 | FAIL | 404 | 1186 ms | Page not found | console: Encountered a script tag while rendering React component. Scripts inside React c |
| P-43 | `/ozrn` | 9 | PASS | 200 | 1237 ms | $OZRN | — |
| P-44 | `/roadmap` | 9 | PASS | 200 | 1127 ms | Roadmap | — |
| P-45 | `/status` | 9 | PASS | 200 | 1623 ms | Network status | — |
| P-46 | `/transparency` | 9 | PASS | 200 | 1312 ms | Transparency | — |
