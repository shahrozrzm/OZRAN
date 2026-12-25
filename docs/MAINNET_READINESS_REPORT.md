# OZRAN — Final Mainnet readiness and security report

- **Date:** 2026-12-10
- **Code commit audited:** `da0e780` on `claude/ozran-build`. The documentation commit that adds this file comes after it and changes no code.
- **Scope:** the owner's "Final Mainnet Readiness & Security Phase" brief (phases 1–6).
- **Rules followed:**
  - no Mainnet token, program, pool or fund movement;
  - no authority change;
  - no fake credentials.
- **Evidence:** every result below links to a run, a file or a transaction. Anything not run says so.

Related documents written for this phase:

| Document | Contents |
|---|---|
| `docs/AUDIT_PACKAGE.md` | Package for an independent security auditor: architecture, threat model, program IDs, commits, evidence, known risks |
| `docs/MANUAL_VERIFICATION.md` | Checks that need a real device, account or person (phase 3) |
| `docs/OPERATIONS.md` | Infrastructure, backups and restore, monitoring, incident response (phase 4) |
| `docs/ENVIRONMENT.md` | Every environment variable, where it lives, Devnet vs Mainnet (phase 4) |
| `docs/MAINNET_DEPLOYMENT.md` | Runbook, now with the Squads migration plan (phases 2 and 5) |

---

## 1. Project-wide QA status (phase 1)

### 1.1 Inventory at `da0e780`

| Area | Count / items |
|---|---|
| Solana programs | 2: `ozran-launchpad` (Anchor 0.32.1) and `ozran-trading-vault` (Anchor 0.32.1) |
| API routes | 106 (`src/app/api/**/route.ts`); OpenAPI 3.1 at `/api/openapi.json`, checked by a sync test |
| GitHub workflows | 8: deploy (Cloudflare), browser matrix, verifiable build, launchpad Devnet, launchpad Mainnet (manual, never run), trading vault Devnet, Devnet evidence, production diagnostics (read-only, new) |
| Environment variables | 38 read by the code (see `docs/ENVIRONMENT.md`) |
| External services | Solana RPC (Helius key set), Jupiter (swap, limit, DCA, prices), Raydium CPMM, Metaplex, Squads v4, Swig, DexScreener, GeckoTerminal, CoinGecko (key set), Google OAuth (keys set), Web Push (VAPID keys set), Resend (**not set**), Neon Postgres via Cloudflare Hyperdrive |

### 1.2 Latest CI results

| Workflow | Run | Commit | Result |
|---|---|---|---|
| Deploy to Cloudflare (types, lint, i18n, tests, migrations, deploy) | latest on `da0e780` | `da0e780` | success |
| Browser matrix (Firefox, WebKit) | latest on `da0e780` | `da0e780` | success |
| Verifiable build | [48495608583](https://github.com/shahrozrzm/OZRAN/actions/runs/48495608583) | `866feaa` | success: both programs MATCH |
| Launchpad program (Devnet) e2e | [48502884950](https://github.com/shahrozrzm/OZRAN/actions/runs/48502884950) | `2805a45` | success: 25 PASS / 0 FAIL |
| Devnet evidence: token mode | [48503564539](https://github.com/shahrozrzm/OZRAN/actions/runs/48503564539) | | 51 PASS / 0 FAIL |
| Devnet evidence: executor mode | [48505952288](https://github.com/shahrozrzm/OZRAN/actions/runs/48505952288) | | 15 PASS / 0 FAIL |
| Production diagnostics (read-only) | [48525218043](https://github.com/shahrozrzm/OZRAN/actions/runs/48525218043) | `da0e780`'s parent | success |

Since `866feaa`, program code has not changed; only `programs/ozran-launchpad/tests/sale.rs` changed (tests). So the verified build still describes the deployed programs.

### 1.3 Test suites run for this report

| Suite | Result | Notes |
|---|---|---|
| Vitest (unit + integration with Postgres) | **221 passed, 1 skipped** (39 files) | The skipped test is the live S3 round-trip; there is no S3 server in this environment |
| `cargo test -p ozran-launchpad` | **29 passed** | 8 unit, 1 layout, 20 program tests, including 1,542 account substitutions |
| `cargo test -p ozran-trading-vault` | **21 passed** | 7 + 7 + 7 |
| API security probe (local production build, local DB) | **149 PASS, 4 INFO, 1 "FAIL"** | The "FAIL" is `GET /api/projects` returning 200 with no session. That is the public list of *approved* projects, so the probe's expectation is wrong, not the code. `qa-audit/2026-12-10/round4/api-probe.json` |
| Admin permission matrix probe | **48 / 48 PASS** | `qa-audit/2026-12-10/round4/admin-probe.json` |
| Extra probes: admin self-escalation, draft visibility, stored XSS on 3 pages | all refused / escaped | `qa-audit/2026-12-10/round4/api-probe-extra.log` |
| `tsc`, `eslint` | 0 errors; 1 old warning | |
| `next build` | success, no warnings | |
| i18n check | 2,608 keys × 6 languages (2,611 after the treasury lock), 0 problems | |

### 1.4 Dependency audits

- **`npm audit --omit=dev`:** 7 moderate, **0 high, 0 critical**.
  - All 7 come from `stream-json` via `jayson` via `@solana/web3.js`. That is the JSON-RPC *server* parser, which OZRAN does not run.
- **`npm audit` (all):** 11 moderate, 0 high.
- **`cargo audit`:** 15 advisories and 21 warnings (unmaintained, unsound or yanked crates).
  - The vulnerable crates are `curve25519-dalek` 3.2/4.1.3, `ed25519-dalek` 1.0.1, `rustls` 0.21, `rustls-webpki` 0.101, `webpki-roots` and `serde_json` 1.0.154.
  - `cargo tree -e normal` shows that none of them is in either program's runtime dependency tree, except `serde_json`. That one is used only by Anchor's proc-macros at compile time and is not in the on-chain binary.
  - The rest come from `solana-program-test` and the Solana client crates used by the tests.
  - Rated **Low**: track, and bump when Anchor/Solana releases allow.

### 1.5 Deployed Devnet programs (read from chain on 2026-12-10)

| Program | ID | Upgrade authority | On-chain SHA-256 (trimmed ELF) | Verified build |
|---|---|---|---|---|
| Launchpad | `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3` | `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK` (single key) | `d058769023eda8a10c0e824039b58d8c34e3d80017b060ecbd861787162e4982` (redeployed 2026-12-10 with `renounce_guardian`, slot 531555114) | MATCH (deploy run 48553006110) |
| Trading vault | `5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg` | `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK` (single key) | `0551b1f586318b2b2163bcf87913c369f9eb485289272de95ba77f7f71862f48` (superseded, see below) | MATCH |

Neither program exists on Mainnet (checked: `getAccountInfo` returns null).

**Re-read from Devnet on 2026-12-12 (final audit).** The trading-vault row above is out of date:

| Program | programData last-deploy slot | On-chain SHA-256 (trimmed ELF) | Matches |
|---|---|---|---|
| Launchpad | 532054462 | `d058769023eda8a10c0e824039b58d8c34e3d80017b060ecbd861787162e4982` | same bytes as the row above and `EVIDENCE.md`. The newer slot is a redeploy of identical code by the "Launchpad program (Devnet)" workflow on commit `6e33fa3` (it then ran on any `programs/**` change; now limited to code) |
| Trading vault | 531945388 | `56bdf9fec3991e6f4f0c1dba0c132a293843c04e93bddc4fb7679c25ea0f74a4` | `EVIDENCE.md` 2026-12-11, copy-bot stage C upgrade, run 48810465167 |

Program sources have not changed since these deploys (later commits only added Rust property tests). Both programs are
still absent from Mainnet.

### 1.6 What changed since `QA_FULL_AUDIT_REPORT.md` sections A–K (audited commit `48447b0`)

| Earlier finding | Status at `da0e780` |
|---|---|
| F-03 high npm advisories (`bigint-buffer`, prisma/effect) | **Resolved**: 0 high (vendored pure-JS `bigint-buffer`, `effect` override) |
| Verifiable build mismatch | **Resolved**: both programs MATCH |
| Rate limiting per instance only | **Resolved**: shared Postgres limiter, live in production (16 buckets seen by the diagnostics run) |
| Launchpad adversarial coverage | **Extended**: 1,542 substitutions and Devnet attack checks |
| Copy-trading executor not run live | **Done on Devnet**: 15/15, and 2 bugs fixed |
| Upload storage on Workers | Production uses `STORAGE_DRIVER=db`, tested against Postgres; S3 path still not run against a real server |
| CSP without nonce | **Open**: needs an architectural decision |
| Pool trades charged no OZRAN fee | **Fixed today** (`f6e78c8`), with receipts |
| Browser crash "readBigUInt64LE is not a function" (pool creation, vault, tx checks) | **Fixed today** (`b32644e`), found by the owner's Devnet test |

---

## 2. Security findings, ranked

Severity reflects impact × likelihood **for the planned controlled Mainnet release**, where Launchpad and automation stay off.

### Critical

None open.

### High

| ID | Finding | Evidence | Fix | Who |
|---|---|---|---|---|
| H-1 | **Mainnet swap fees go to the old wallet.** Row `trading_bps:mainnet` has treasury `Er6D2q…yA4n4o`. All other rows and `PLATFORM_FEE_TREASURY` use `DrQADo…Vuwe5` | Diagnostics run 48525218043 | **Fixed by R-1 (treasury lock):** a row outside the lock now pays `PLATFORM_FEE_TREASURY` (DrQA). Verified on the live `/api/trade/fee` after deploy | Done |
| H-2 | **Single hot key controls fees and admin.** `ADMIN_WALLETS` grants Super Admin, and an admin can point any fee row at any address (capped at 1 % for swaps and 10 SOL per creation). A compromised admin browser wallet redirects revenue | Code: `src/app/api/admin/fees/route.ts` | **R-1 done** (owner-approved 2026-12-10): fees can only go to `PLATFORM_FEE_TREASURY` or `FEE_TREASURY_ALLOWLIST`, both set in GitHub. Still open: move the admin to a hardware wallet | Owner (hardware wallet) |
| H-3 | **Program upgrade authority is one key** (`ddH2v1x2…`) on Devnet; the Mainnet workflow would use another single key | §1.5 | Squads migration plan, `docs/MAINNET_DEPLOYMENT.md` §3. Required before any Mainnet program | Owner, after approval |
| H-4 | **No independent audit** of either program or of the server executor | — | `docs/AUDIT_PACKAGE.md` is ready to send | Owner |

### Medium

| ID | Finding | Evidence | Fix |
|---|---|---|---|
| M-1 | **Hyperdrive query caching is on** (`caching.disabled: false`). Plain reads can be served up to about 60 s (+15 s stale) old. That covers session lookup after logout or revocation, user restriction, role and permission changes, and fee rows. Writes and atomic updates are not affected, so replay protection (nonce burn, signal receipts, rate limiter upserts) still holds. **Not reproduced on production** (it would need writes); based on the documented default | Diagnostics run | **Done** (owner-approved 2026-12-10): every deploy now runs `wrangler hyperdrive update … --caching-disabled true` and fails if caching is still on |
| M-2 | **No alerting.** Error alerts are emailed through Resend, which is not configured; no uptime monitor | `src/lib/server/errors.ts` | **Partly done:** scheduled uptime monitor (`uptime-monitor.yml`, every 15 min; GitHub emails failures). Still to do: Resend email alerts for server errors (needs a domain) |
| M-3 | **Mainnet is already enabled in production** (`NEXT_PUBLIC_ENABLE_MAINNET=true`): token creation, swaps, pool trades, DCA and limit orders accept real funds, but no Mainnet transaction has been tested by the owner | `.github/workflows/deploy-cloudflare.yml` | Owner runs the small Mainnet smoke tests M1–M7 (`docs/MAINNET_DEPLOYMENT.md` §0), or sets the GitHub variable `ENABLE_MAINNET=false` until then (emergency switch added after `da0e780`) |
| M-4 | **Treasury holds 0 SOL on Mainnet.** Swap fees under 890,880 lamports are skipped, so swaps under about 0.3 SOL pay no fee; creation fees (0.05 SOL) are fine. *Update 2026-12-25:* the network's minimum is now 329,600 lamports and the code asks the network for it, so only swaps under about 0.11 SOL pay no fee while the wallet is empty | RPC read | Owner sends about 0.002 SOL to `DrQADo…` on Mainnet |
| M-5 | **CSP still allows `'unsafe-inline'` scripts** (no nonce); an XSS sink would execute | `next.config.ts`, QA report fix 6 | **In progress** (owner chose option A): Trusted Types Report-Only + `/api/csp-report` live; decide enforcement after about 2 weeks of reports (`docs/CSP_PLAN.md`) |
| M-6 | **Edge/WAF limits not configured.** The app limiter cannot absorb volumetric floods | — | Cloudflare WAF rate-limit rules on `/api/*` (owner, dashboard) |
| M-7 | **Database backups not verified.** Neon point-in-time restore exists, but the retention for this plan has not been checked and no restore was rehearsed | — | `docs/OPERATIONS.md` §3: check retention, rehearse a branch restore |

### Low

| ID | Finding | Fix |
|---|---|---|
| L-1 | Rust advisories in test and client tooling only (§1.4) | Track; bump with Anchor/Solana |
| L-2 | Launchpad guardian could not renounce itself | **Fixed** (owner-approved 2026-12-10): `renounce_guardian` instruction, refused while paused; program tests, layout fixture, Devnet e2e |
| L-3 | The S3 upload driver is never run against a real S3 server; production uses `db` | Run the live test once against an R2 test bucket if S3 is chosen |
| L-4 | Production runs on `*.workers.dev`; no own domain | Buy a domain; it is also needed for email |
| L-5 | The fee edit dialog kept the previous scope's values (contributed to H-1) | **Fixed** in `da0e780` |
| L-6 | Pool trades are built in the browser, so a user can bypass the OZRAN fee by building their own transaction (as on any Raydium UI) | Accepted: revenue only, not a security issue |

### Verified as holding (re-checked on `da0e780`)

- **Auth:** SIWS nonce is single-use (atomic burn) and expires. Sessions are httpOnly, Secure, SameSite=Lax cookies with a 30-day sliding TTL, revocable per device.
- **CSRF:** same-origin check on every mutating route.
- **IDOR:** cross-user access refused on every resource the probe covers. Admin routes are permission-checked (48/48).
- **SSRF:** Workers flag `global_fetch_strictly_public`; the metadata and upload URLs are app-hosted.
- **Replay and duplicate execution:**
  - launchpad receipts and seeds;
  - vault per-signal on-chain receipt;
  - executor DB claim;
  - `tradingHistory`/`feeReceipt` unique keys.
- **Fees:**
  - computed on the server;
  - shown before signing;
  - in the same transaction as the service;
  - counted only from on-chain transfers to the configured treasury;
  - receipt written once.
- **Server-side feature gates (not only hidden buttons):**
  - `LAUNCHPAD_MAINNET` refuses Mainnet sale actions (`projects/[id]/sale`);
  - `MAINNET_AUTOMATION_ALLOWED = false` refuses Mainnet automation in code;
  - the trading vault has no Mainnet deployment;
  - swap, DCA, limit, vault build and token prepare all check `NEXT_PUBLIC_ENABLE_MAINNET` on the server.
- **Secrets:**
  - only in GitHub secrets and Worker secrets;
  - the deploy log prints names, never values;
  - the diagnostics workflow prints no connection string;
  - the executor key is never logged or returned.

---

## 3. Mainnet readiness checklist

✅ = done with evidence · ⬜ = open · 🚫 = must stay off

| # | Item | Status |
|---|---|---|
| 1 | Programs reproducible and matching (verifiable build) | ✅ |
| 2 | All automated suites green on the audited commit | ✅ |
| 3 | 0 high/critical npm advisories | ✅ |
| 4 | Shared rate limiting live | ✅ |
| 5 | Fees verified on chain, with receipts (Devnet: OZR-000001) | ✅ |
| 6 | Owner's Devnet tests: token, pool, buy/sell, signing | ✅ (owner, 2026-12-10) |
| 7 | Mainnet swap treasury corrected (H-1) | ✅ by the treasury lock |
| 8 | Treasury funded with about 0.002 SOL on Mainnet (M-4) | ⬜ owner |
| 9 | Fee treasury lock (R-1) ✅; admin on a hardware wallet ⬜ (H-2) | partly |
| 10 | Hyperdrive caching disabled (M-1, R-2) | ✅ |
| 11 | Alerting: uptime monitor ✅; Resend error emails ⬜ (M-2) | partly |
| 12 | Owner Mainnet smoke tests M1–M7 with small amounts | ⬜ owner |
| 13 | Backups: retention checked, restore rehearsed (M-7) | ⬜ owner |
| 14 | WAF rate limits (M-6) | ⬜ owner |
| 15 | Own domain + HTTPS (L-4) | ⬜ owner |
| 16 | Legal review of Terms, Privacy, Risk; legal entity fields set | ⬜ owner |
| 17 | Squads multisig for program authority (H-3) | ⬜ before any Mainnet program |
| 18 | Independent audit of launchpad + vault + executor (H-4) | ⬜ before Launchpad/automation |
| 19 | Launchpad real-money sales | 🚫 off until 17 + 18 + legal |
| 20 | Automated copy trading on Mainnet | 🚫 off until 17 + 18 + legal |
| 21 | $OZRN Mainnet token | 🚫 not created; owner decision later |

---

## 4. Remaining code changes (each needs owner approval)

| ID | Change | Size | Why |
|---|---|---|---|
| R-1 | Lock fee treasuries: a fee row may only use `PLATFORM_FEE_TREASURY` (or addresses in a GitHub variable allow-list); the admin UI cannot type an arbitrary address | Small | **Done** |
| R-2 | Disable Hyperdrive caching (one `wrangler` command in CI, or the dashboard) | Config | **Done** |
| R-3 | CSP hardening: plan in `docs/CSP_PLAN.md` (recommended: Trusted Types, Report-Only first; nonce CSP later only if dynamic rendering is accepted) | Small (A) / medium-large (B) | M-5; option A steps 1–2 **done** |
| R-4 | `renounce_guardian` in the launchpad (needs a redeploy and a new audit scope) | Small program change | **Done** |
| R-5 | A Devnet rehearsal workflow for Squads: create a multisig and move the **Devnet** upgrade authority to it, then upgrade once through a proposal | Medium | H-3; **automated rehearsal done** 2026-12-11 with a throwaway program (`docs/EVIDENCE.md`). The owner's run with hardware wallets is still open |
| R-6 | Copy-trading bot upgrade: plan in `docs/COPY_BOT_UPGRADE_PLAN.md` (stages A–D) | Large | Product |

---

## 5. Tasks requiring the owner

1. ~~Fix the Mainnet swap row treasury~~: no longer needed, the treasury lock sends it to `DrQADo…` (H-1). Optionally edit the row once so the stored value matches.
2. Send about **0.002 SOL** to `DrQADo…` on Mainnet (M-4).
3. Move the admin wallet (`ADMIN_WALLETS`) to a hardware wallet.
4. R-1, R-2 and R-4 approved and done (2026-12-10); R-5 automated rehearsal done (2026-12-11). Decide R-3 (`docs/CSP_PLAN.md`).
5. Resend account and a **domain** (email needs a domain).
6. An uptime monitor (for example a free external pinger) on `/api/status`.
7. Neon: check backup retention; rehearse a restore to a branch (`docs/OPERATIONS.md` §3).
8. Cloudflare WAF rate-limit rule for `/api/*`.
9. Manual checks in `docs/MANUAL_VERIFICATION.md`: Google login, Phantom extension, Phantom mobile, session revocation, push on a real phone.
10. Small Mainnet smoke tests M1–M7, run by you with your own wallet (`docs/MAINNET_DEPLOYMENT.md` §0 and §6).
11. Squads multisig: 2-of-3 on separate hardware wallets, held by different people.
12. Send `docs/AUDIT_PACKAGE.md` to an independent auditor.
13. Legal review; set `LEGAL_ENTITY_*`, `SUPPORT_EMAIL`, `SECURITY_EMAIL`.

---

## 6. Estimated costs

These are typical public prices, not quotes. **Verify before buying.**

| Item | Monthly (small launch) | Notes |
|---|---|---|
| Cloudflare Workers (Paid) | about $5 + usage | Cron triggers and CPU time; the free tier is too tight for cron + traffic |
| Neon Postgres | $0 (free) → about $19+ (Launch) | Paid plans give longer point-in-time restore |
| Solana RPC (Helius) | $0 (free) → about $49+ (Developer) | The main cost driver as users grow |
| Jupiter API key | $0 (lite) → paid tiers | Needed for higher rate limits |
| Resend | $0 (3k emails/month free) → about $20 | |
| Domain | about $10–15 / year | Cloudflare Registrar sells at cost |
| Uptime monitor | $0 – $10 | |
| **Running total** | **about $5 – $110 / month** | |
| Independent audit (one-off) | usually **$10k – $60k+** | Depends on firm and scope: two Anchor programs (about 960 + 890 lines of Rust) + executor service |
| Legal review (one-off) | varies widely by jurisdiction | |
| Mainnet program deploys (one-off, if Launchpad goes live) | about 3–6 SOL rent per program, refundable on close | Plus Squads transaction fees |

---

## 7. Recommendation

**Controlled Mainnet release of the non-custodial features (token creation, swaps, pool trades, DCA and limit orders): GO, after items 7, 8, 9 and 12 of the checklist.**

- These features already run on Mainnet in code and share their logic with the Devnet paths the owner tested.
- They touch no OZRAN program.
- Users sign every transaction.
- **But** no Mainnet transaction has yet been confirmed by the owner, and the swap treasury is wrong today.

Until items 7, 8, 9 and 12 are done, treat Mainnet as **NO-GO** (or set the GitHub variable `ENABLE_MAINNET` to `false` and redeploy).

**Launchpad real-money sales: NO-GO.** Needs an independent audit, Squads authority, legal review and the Mainnet program deploy.

**Automated copy trading on Mainnet: NO-GO.** Needs the same, plus an audit of the executor service.

**$OZRN Mainnet token: not part of this release.** Owner decision after the above.

## Code review of Mainnet paths (2026-12-11)

A review of the code that runs with real funds (sign-in, swaps, fee, trade record, token creation, exports).
Each fix has a test that fails against the old code.

| # | Finding | Fix | Files | Test |
|---|---------|-----|-------|------|
| 1 | Open redirect: `?next=` accepted `/\evil.com` and control characters | `sanitizeNext` refuses backslashes, control chars, `//`, `://`, and anything that resolves to another origin | `src/lib/auth/redirect.ts` | `tests/unit/redirect.test.ts` |
| 2 | Fee ledger missed fees paid to an older, still allowed treasury | `trade/record` looks for the fee across the current treasury and the allowlist | `src/app/api/trade/record/route.ts` | `tests/integration/trade-record-pool.db.test.ts` |
| 3 | The browser trusted the server's treasury address without a check | Build bakes `NEXT_PUBLIC_FEE_TREASURIES` (from the GitHub vars `PLATFORM_FEE_TREASURY` and `FEE_TREASURY_ALLOWLIST`); the client refuses to sign a fee to any other address | `src/lib/fee-treasuries.ts`, `src/lib/client/verify-server-tx.ts`, `src/components/trade/devnet-trade.tsx`, `.github/workflows/deploy-cloudflare.yml` | `tests/unit/fee-treasuries.test.ts` |
| 4 | Token creation could be finalized twice (two notifications, two audit rows) | Claim the row with a conditional `updateMany` before side effects | `src/lib/server/token-creations.ts` | `tests/integration/token-finalize-race.db.test.ts` |
| 5 | `trade/record` returned another user's row for a known signature | 409 instead | `src/app/api/trade/record/route.ts` | `trade-record-pool.db.test.ts` |
| 6 | Two parallel records of one signature gave a 500 | P2002 caught: own row returned, other user 409 | same | same |
| 7 | A failed transaction that never touched the swap program was still recorded | Program check runs before the failed-transaction branch | same | same |
| 8 | Quote used a cached fee that could differ from the fee checked at record time | `getFee` read fresh | `src/app/api/trade/quote/route.ts` | covered by existing quote tests |
| 9 | Anyone could lock a wallet out of sign-in by flooding challenges for its address | Per-address limit now counts per (IP, address); the per-IP limit stays | `src/app/api/auth/wallet/challenge/route.ts` | `tests/integration/wallet-challenge-limit.db.test.ts` |
| 10 | Trade history CSV did not guard against spreadsheet formulas | Uses the shared `csvCell` (prefixes `'` to cells starting with `= + - @`) | `src/app/api/trade/history/route.ts` | `tests/unit/csv-cell.test.ts` |

Checks run: `tsc`, lint (0 errors), i18n check, full Vitest (64 files, 314 passed, 1 skipped), production build.

Remaining limitations: the baked treasury check is only as good as the GitHub vars at build time (empty list = no
check); the Mainnet swap path is still unproven on-chain until the owner runs smoke test M1.

---

## Completeness status (2026-12-11)

Work the owner approved on 2026-12-11 ("finish the site first, then Mainnet"):

| Item | Result | Evidence |
|---|---|---|
| Full site check: 37 paths × 6 locales × desktop and mobile (444 page loads, signed in) | No console errors, no failed same-origin requests, no horizontal overflow, no broken images, no raw message keys. Only finding: the intentional 404 page | Local crawl against a production build (`next start`) |
| Code review fixes (redirect, fee treasury allow-list, trade ledger races, challenge limit, CSV) | Fixed with tests | Commit `582c850` |
| Copy bot stage C: OZRAN fee capped at 1% on chain (30 bps set), owner terms, take-profit/stop-loss self-exits, owner close-position | Devnet program upgraded, build hash = on-chain hash; live buy/sell smoke with the fee paid to the treasury | `docs/EVIDENCE.md` (2026-12-11 sections), `docs/COPY_BOT_UPGRADE_PLAN.md` "Stage C" |
| R-5 Squads 2-of-3 rehearsal | Passed on Devnet with a throwaway program | `docs/EVIDENCE.md` R-5 section |

Not done, by design or still open:

- Copy bot: Jupiter routes inside the vault (no Devnet deployment to test on), trailing stop, closing `Terms` together
  with the vault (trailing stop: owner decided not to build it, 2026-12-11). A live take-profit exit was shown on
  Devnet; stop-loss exits are covered by tests only.
- Existing Devnet vaults (including the owner's) must turn automation on again once to accept the fee terms.
- Independent security audit of both programs (required before any real-money launchpad sale or vault use on Mainnet).
- Owner tasks in section 5 (hardware wallets and the real Squads setup, backups, WAF, domain and email, manual checks,
  the small Mainnet smoke tests M1–M7). No Mainnet program, token, pool or transaction was created in this work.

---

## Launchpad expansion (2026-12-12)

The owner's "Complete Competitive Launchpad Expansion" adds a bonding-curve launchpad to the existing program `ozran-launchpad`. It covers:
- curve trading, graduation and Raydium CPMM migration;
- on-chain launch protection;
- LP burn or lock;
- token locks and vesting;
- project verification;
- Trust Score factors, analytics, the simulator, creator reputation and ranking.

Feature status is in `docs/IMPLEMENTATION_MATRIX.md`. Evidence is in `docs/TEST_EVIDENCE.md`.

**Verdict: the launchpad expansion is NOT Mainnet-ready.** It is complete and verified on **Devnet** only.

| Item | State |
|---|---|
| Devnet program | `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3`, build `583411939dbd…dc13`; deployed program equals the build (run [48988345609](https://github.com/shahrozrzm/OZRAN/actions/runs/48988345609)) |
| Devnet end-to-end | PASS (run [48989336235](https://github.com/shahrozrzm/OZRAN/actions/runs/48989336235)): protection refusals; trading; graduation; permissionless migration with LP burned and with LP locked; lock refusals; vesting claims |
| Automated tests | vitest 88 files / 495 passed; Rust program tests all pass; e2e desktop + mobile; Firefox and WebKit in CI |
| Mainnet gate | `NEXT_PUBLIC_LAUNCHPAD_MAINNET` off by default; the cron and cranker skip Mainnet |
| Internal review | `docs/SECURITY_REVIEW.md`. **Internal, not an audit.** One medium finding (LP-1) fixed and deployed to Devnet. LP-2 open (needs an owner decision). |

### Blocking before any Mainnet launchpad use

1. **An independent security audit** of `programs/ozran-launchpad`, covering the curve, migration and locker code added here. **Requires audit.**
2. **LP-2** — decided 2026-12-12: other-treasury curves are hidden from listings and keep a warning on their page (`SECURITY_REVIEW.md`). Recommended: also hard-code the treasury in the program version sent to the audit; if the program changes, re-test on Devnet.
3. **Mainnet program deployment** by the owner's funded deployer, with the upgrade authority moved to the Squads 2-of-3 multisig. **Requires owner action. Not done.**
4. **A funded OZRAN fee treasury on Mainnet** (at least the rent minimum, see LP-3), and the fee setting in the admin. **Requires owner action.**
5. **Optional: a separate low-value `CURVE_CRANK_KEY`** for automatic migration. Without it, users migrate from the curve page. **Requires owner action.**
6. **Small Mainnet smoke tests with owner-approved amounts:** create, buy, sell, graduate, migrate, lock. Only after steps 1–4. **Requires owner action.**
7. **Turning on the gate** (`NEXT_PUBLIC_LAUNCHPAD_MAINNET`) only after all of the above. **Requires owner action.**

No Mainnet program, token, curve, pool or transaction was created in this work, and no funds were moved. The official $OZRN token, its pool and the final token allocations still wait for the owner's explicit approval.
