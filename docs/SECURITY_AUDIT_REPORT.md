# Security audit report — 2026-12-12

Internal security review of branch `claude/ozran-build` by the development assistant. **This is not an independent audit** and does not replace one (see H-4 in `MAINNET_READINESS_REPORT.md`). Earlier reviews this builds on: `SECURITY_REVIEW.md`, `FINAL_AUDIT_2026-12.md`, `QA_FULL_AUDIT_REPORT.md`.

## Method

1. **Route matrix**: all 145 API routes read for authentication (`requireUser`, `requireActiveUser`, `requirePermission`), ownership scoping, zod validation, the `route()` wrapper (CSRF same-origin check on mutations) and rate limits.
2. **Automated probe**: 1,214 unauthenticated, cross-origin and malformed requests (bad JSON, bad ids, path traversal, oversized and wrong-type fields, SQL/HTML payloads) against a local production build (`next start`). Result: 0 stack traces, 0 database errors leaked, 0 unexpected 2xx on protected routes; 2 × 502 (B-3, fixed).
3. **Targeted review** of auth/sessions, admin roles, project review, governance votes, support tickets, trade recording, token actions, curve fees, copy-trade webhook and cron.
4. **Programs**: fee routing, PDA seeds, signer and owner checks, overflow (checked math), double execution, escrow/vault withdrawal and lock/vesting release, upgrade authority — by source review plus `cargo test` (83 tests).
5. **Config**: headers, CSP, secrets in git, `NEXT_PUBLIC_*` values, `npm audit`, Devnet/Mainnet separation.

## Findings

| ID | Severity | Finding | Files | Root cause | Fix | Tests | Status |
|---|---|---|---|---|---|---|---|
| S-1 | **High** (privilege escalation by staff) | A staff member with `admin.users.manage` (not Super Admin) could **make any user — including themselves via another account — a Super Admin**, demote a Super Admin, or suspend one. A holder of `admin.roles.manage` could create a role carrying `admin.roles.manage` or add it to a role. Also, the seeded Super Admin role did not receive permissions added after it was first created | `src/lib/server/session.ts`, `api/admin/users/[id]/route.ts`, `api/admin/roles/route.ts`, `api/admin/roles/[id]/route.ts` | Permission check only on the generic permission, not on the target's or new role's level | `assertSuperAdmin()`: granting/removing Super Admin, restricting a Super Admin, and granting `admin.roles.manage` now require the caller to be Super Admin; `ensureRole` fills missing Super Admin permissions | `tests/integration/admin-roles.db.test.ts` (4 tests) | **Fixed** `d13c370` |
| S-2 | Low | Signature parameter not length-checked (RPC 502) | `validators.ts` | — | See B-3 | 3 unit tests | **Fixed** `4097674` |
| S-3 | Low | 429 without `Retry-After` | `api.ts` | — | Header added; limit unchanged | 2 unit tests | **Fixed** `ee60f1f` |
| S-4 | Medium (open) | CSP `script-src` still allows `'unsafe-inline'` (= M-5 / FA-4) | `next.config.ts` | Next.js inline bootstrap scripts | Trusted Types Report-Only collecting reports; enforcement is an owner decision (`CSP_PLAN.md`) | — | Open |
| S-5 | Low (accepted) | `npm audit --omit=dev`: 7 moderate, all `stream-json ≤ 3.5.0` via `jayson` via `@solana/web3.js` 1.x and wallet adapters | `package-lock.json` | Upstream | `jayson` uses `stream-json` only in server utilities our code never calls; fixing needs a breaking web3.js upgrade | — | Accepted, tracked |

## Checked and holding

| Control | Evidence |
|---|---|
| Wallet sign-in (SIWS) | Nonce burned atomically before verification (`updateMany … usedAt: null`), reuse and expiry refused and logged; ed25519 verify; challenge rate limit 20/min per IP and 10/min per IP+address |
| Sessions | httpOnly cookie, `SameSite=Lax`, `Secure` in production; 30-day sliding TTL; restricted/banned users refused by `requireActiveUser` |
| CSRF | Every mutating route goes through `route()` → `assertSameOrigin`; e2e "mutations from another origin are rejected" passes |
| IDOR | Projects, tokens, tickets, watched wallets, alerts, receipts, copy settings and push subscriptions are scoped by `userId`; e2e "never shows one user's recorded trade to another" passes |
| Replay | Trade/fee recording keyed by unique signature; governance votes unique per proposal+wallet and signed; copy-trade signals have receipts; cron and webhook use `timingSafeEqual` |
| SSRF | Push endpoints restricted to known push services (e2e rejects `169.254.169.254` and look-alike hosts); external fetches go to fixed hosts |
| Uploads | Type and size limits, served with a sandbox CSP and `nosniff` |
| Open redirect | Redirect targets limited to same-site paths (fixed earlier, `FINAL_AUDIT_2026-12.md`) |
| SQL injection | Prisma parameterised queries; no `$queryRawUnsafe` / `$executeRawUnsafe` in application code |
| Headers | `nosniff`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, Referrer-Policy, HSTS, Trusted Types Report-Only |
| Secrets | Secret scan of the tree and history: only `.env.example` (no values); no keys, seeds or wallet files committed; `NEXT_PUBLIC_*` hold only public addresses and flags. GitHub secrets were not inspected (as instructed) |
| Prod/Devnet separation | Production deploy log of `43aa965`: "Mainnet enabled: false · Launchpad Mainnet: false". Mainnet routes are refused server-side when the flag is off (FA-1, FA-2) |
| Fee destinations | Server fees can only go to `PLATFORM_FEE_TREASURY` or `FEE_TREASURY_ALLOWLIST` (both GitHub variables, R-1); fee caps enforced server-side |
| Programs | Signer/owner/PDA constraints on every instruction; checked arithmetic; curve vault and lock releases only to the recorded creator/beneficiary after the unlock time; no admin instruction can move user funds; guardian can pause but not withdraw |

## Open security items (owner action)

H-2 hardware wallet for admin, H-3 Squads multisig upgrade authority before any Mainnet program, H-4 independent audit, M-5 CSP enforcement, M-6 Cloudflare WAF rules, M-7 backup restore rehearsal, LP-2 platform treasury chosen by the curve creator. Details in `REMAINING_ISSUES.md`.
