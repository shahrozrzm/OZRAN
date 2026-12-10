# QA audit evidence — 2026-12-10

Main report: [`docs/QA_FULL_AUDIT_REPORT.md`](../../docs/QA_FULL_AUDIT_REPORT.md). Audited commit: `48447b0`.

| Path | What it is |
|---|---|
| `inventory/inventory.json`, `inventory/build-inventory.py` | Inventory: 45 page files, 105 API route files (130 handlers), 41 models, 13 migrations, 2 programs, env names, tests, locales |
| `inventory/api-auth.txt` | Auth class per API handler (heuristic from source) |
| `inventory/crawl-routes.txt` | The 46 routes crawled |
| `page-crawl.cjs` → `logs/crawl-local.jsonl`, `tables/pages.md`, `tables/gating.md`, `screenshots/` | Page crawl, 414 loads (screenshots saved as JPEG to keep the repo small) |
| `api-probe.ts`, `api-probe-extra.ts` → `api/api-results.json`, `tables/api-results.md` | API, auth and security probes (local server only) |
| `admin-probe.ts` → `api/admin-results*.json`, `tables/admin-results.md` | Admin role matrix and admin writes (refuses a non-local database) |
| `ui-flows.cjs` → `logs/ui-flows*.json` | RTL, persistence, keyboard, palette, deep links |
| `a11y-axe.cjs`, `a11y-detail.cjs` → `logs/a11y-*.{json,txt}` | axe WCAG A/AA scan |
| `perf-browser.cjs` → `logs/prod-browser-perf.jsonl`; `logs/prod-timings.csv`, `logs/prod-headers.txt` | Production read-only performance and headers |
| `verify-signatures.py` → `devnet/signature-status.json`; `devnet/programs.txt` | Devnet evidence re-verification (read-only RPC) |
| `contracts/cargo-test.log` | Anchor program tests |
| `playwright-report/index.html`, `logs/playwright.log` | Playwright E2E HTML report |
| `logs/tsc.log`, `logs/eslint.log`, `logs/i18n.log`, `logs/vitest.log`, `logs/npm-audit.json`, `logs/prisma-migrate.log` | Static checks and suites |
| `MISSING_COVERAGE.md` | Everything not executed, with what is required |

No secrets, private keys, wallet files or real user data are in this folder. The probe scripts create throw-away keys in memory only.
