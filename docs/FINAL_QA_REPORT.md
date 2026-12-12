# Final QA report — 2026-12-12

Task: "OZRAN — Comprehensive Bug Fix, Security Audit & Quality Assurance". Branch `claude/ozran-build`. Internal review by the development assistant; **not an independent audit, and not an authorization or recommendation to launch on Mainnet.**

## 1. Overall health

The codebase is in good shape for a Devnet/test deployment.

- All automated suites pass: TypeScript, ESLint (0 warnings), 6-locale translations, production build, 512 vitest tests (unit, real-database integration, LiteSVM), 83 Rust program tests, and 179 Chromium e2e tests (desktop + mobile).
- Six bugs (one High, one Medium, four Low including test and lint items) and one High privilege-escalation issue were found and fixed, each code fix with a regression test.
- No issue was found that lets anyone move another user's funds or change a fee destination without the owner-controlled GitHub variables.

## 2. Bugs found and fixed

Details: `BUG_AUDIT_REPORT.md`.

| # | Severity | Summary | Commit |
|---|---|---|---|
| B-1 | High | Unconfirmed transactions (90 s timeout) shown as completed in 10 places | `6732765` |
| B-2 | Medium | Project review transitions not atomic; missing history; invalid reject/suspend | `43aa965` |
| B-3 | Low | Malformed signatures reached the RPC (502) | `4097674` |
| B-4 | Low | Unrealistic test fixture after B-3 (blocked one deploy) | `ee60f1f` |
| B-5 | Low | No `Retry-After` on 429; e2e helper did not wait | `ee60f1f` |
| B-6 | Low | Lint warnings | `6732765`, `ee60f1f` |

## 3. Security

Details: `SECURITY_AUDIT_REPORT.md`.

| Severity | Finding | Status |
|---|---|---|
| **High** | S-1: staff with user-management permission could create Super Admins or restrict one; role managers could hand out role management | **Fixed** `d13c370` |
| Medium | CSP `'unsafe-inline'` (M-5) | Open, owner plan |
| Low | Signature length (S-2), `Retry-After` (S-3) | Fixed |
| Low | npm advisories via web3.js 1.x (S-5) | Accepted |

No Critical finding. Checked and holding:

- SIWS nonce burn, sessions, CSRF, IDOR scoping, replay protection;
- SSRF filter, uploads, open redirect, SQL injection, headers;
- secrets, Devnet/Mainnet separation;
- program signer, PDA and owner checks.

## 4. Financial and transaction integrity

Details: `TRANSACTION_INTEGRITY_REPORT.md`.

- **Rule 1 (no false success).** After B-1, every client flow either confirms on chain or shows "not confirmed yet". A test guard stops new code from ignoring an unconfirmed result.
- **Rule 2 (no unauthorized withdrawal or silent destination change):**
  - server fee destinations are locked to owner-set GitHub variables, and changes are audit-logged;
  - program releases go only to contributors, creators and beneficiaries, under on-chain checks;
  - the trading-vault delegate cannot withdraw;
  - no admin instruction can move user funds.
- **LP-2 (curve creator chooses the platform treasury, revenue only):** decided after the report — such curves are no longer listed, ranked or sponsored, and their page explains why (options 2 + 3).

## 5. Performance

Details: `PERFORMANCE_REPORT.md`.

- Local production build: pages answer in 5–12 ms, API reads in 15–18 ms.
- Home HTML is 48 KB gzip; the largest JS chunk is 99 KB gzip.
- Polling is visibility-gated (10–120 s). No N+1 or RPC waste was found.
- No change was needed.

## 6. Tests

Details: `TEST_RESULTS.md`.

- **Executed-passed:** all suites listed above.
- **Not executed:** Devnet re-run (no program change; prior evidence valid) and Mainnet (not allowed).
- **Needs external/manual:** real phone wallets, hardware wallets, a real S3 bucket.
- **Firefox/WebKit (CI, run 49022164972):** Firefox 158 passed, WebKit 179 passed.

## 7. Remaining issues and approvals needed

See `REMAINING_ISSUES.md`.

**Owner decisions:**
- hardware wallet for admin (H-2);
- Squads upgrade authority (H-3);
- funding the Mainnet treasury (M-4);
- final $OZRN allocations.

**External:**
- independent audit (H-4);
- WAF rules (M-6);
- backup restore rehearsal (M-7);
- CSP enforcement (M-5);
- domain and email alerts.

## 8. Mainnet readiness

**Not ready, and not authorized.** H-2, H-3 and H-4 must be closed before any Mainnet program or real-money launch.

Production keeps Mainnet disabled. This task:
- made no Mainnet deploy or transaction;
- created no token or pool;
- moved no funds;
- changed no wallet authority or treasury ownership;
- changed no fee destination.

## 9. Commits in this task

| Commit | Summary |
|---|---|
| `6732765` | fix: never report an unconfirmed transaction as done |
| `43aa965` | fix: atomic project review transitions with a complete history |
| `4097674` | fix: refuse transaction signatures that are not 64 bytes before calling the RPC |
| `d13c370` | security: only a Super Admin can grant, remove or restrict Super Admin access |
| `ee60f1f` | test: realistic 64-byte signature fixture, Retry-After on 429, lint clean |
| `38d61b4` | docs: QA reports |
| `c91f755` | launchpad: hide curves whose platform fee is not OZRAN's from listings (LP-2) |
| (next commit) | fix: an RPC error is never shown as "program not deployed" (B-7) |
