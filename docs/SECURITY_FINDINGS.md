# Security findings — engineering audit (2026-12-17)

Scope: source review of the authentication, session, authorization, financial-record and integration code on
branch `claude/live-qa` (baseline 46468fb), plus dependency and build checks. No penetration test against
production was run in this audit. No secret values were read. Mainnet stayed disabled throughout.

**No P0 or P1 security defect was found.** This does not mean none exist; see "Limits" at the end.

## Findings

| ID | Sev. | Area (OWASP) | Finding | Status |
|---|---|---|---|---|
| BUG-010 | P3 | A01 Broken access control | RESTRICTED accounts could edit, submit, launch and attach sales to launchpad projects | FIXED on branch (7a6bc01) |
| BUG-014 | P3 | A04 Insecure design | A failure while moving an approved project back to review was ignored after the new launch parameters were saved (moderation bypass in an edge case) | FIXED on branch (71efe46) |
| BUG-011 | P3 | A09 Logging & monitoring | Fee reconciliation wrote false "discrepancy" security audit entries when the RPC failed | FIXED on branch (6e23180) |
| BUG-016 | P4 | A09 Logging & monitoring | Failed alerts (emergency switch, manual-intervention curve) and failed jobs were not logged | FIXED on branch (2133b11) |
| BUG-017 | P3 | A01 Broken access control | A failed token-creation check wrote to the transaction record of the submitted signature without checking its owner: one user could turn another user's confirmed record into FAILED | FIXED on branch (6b053a3) |
| BUG-015 | P4 | A04 Insecure design | One fee payment can satisfy the fee check of two creations in a hand-built transaction; no gain, but a stuck record and 500s | FIXED on branch (6b053a3) |
| BUG-009 | P1 (ops) | Availability / recovery | No off-site backup has ever been made (secret not set) | OPEN (owner) |
| OBS-2 | info | A06 Vulnerable components | 7 moderate advisories (`stream-json` via `jayson` via `@solana/web3.js`); the vulnerable code is not loaded | Accepted, documented |
| OBS-1 | info | A01 | Moderators can resolve ops alerts / errors (audit-logged) | Design, unchanged |
| OBS-5 | info | A10 SSRF | Webhook URL guard does not resolve DNS; relies on the platform for private ranges | Not verified |

## Areas checked and found sound

| Area | What was checked |
|---|---|
| Wallet sign-in (SIWS) | Nonce single-use, burned before verification. 5-minute expiry. Purpose bound (`login` / `link`). Link requires a session and refuses wallets of other accounts. Suspended/deleted users refused. Rate limits. |
| Google OAuth | `state` plus PKCE S256. Cookie scoped to `/api/auth/google`, httpOnly, 10 min. Only verified emails accepted. `next` sanitized twice. Suspended/deleted users refused even when matched by email. Linking needs a session and refuses Google accounts of other users. |
| Session | `ozran_session`: httpOnly, `SameSite=Lax`, `Secure` in production, 30-day sliding expiry. Suspended/deleted users get no session. Suspension revokes sessions. |
| CSRF | `route()` checks same-origin on every mutation; cross-origin POST returns 403 (verified live during the BUG-002 deployment). |
| Admin | Every `/api/admin/*` route checks a permission. Admins cannot change their own role or status. Only Super Admin can grant or remove Super Admin. Only role managers can restrict administrators. |
| IDOR | About 30 `[id]` routes. Ownership is checked via `userId` filters or helpers (`ownEndpoint`, `ownTokenWhere`, `loadVaultFor`, `loadProject`). Not-owned ids give 404. |
| Financial records | Token creation: on-chain verification, atomic claim, idempotent upserts (the failure path's record write was not owner-checked: BUG-017, fixed). Trade recording: amounts from on-chain balance deltas only, payer must be a linked wallet, fee must go to an allowed treasury, duplicate signatures rejected. Contributions and claims: unique signatures. Governance votes: wallet signature over the exact message, one vote per account and per wallet. |
| Uploads | Type from magic bytes (PNG/JPEG/WebP/GIF), SVG refused. 2 MB. Random names. Rate limit. Requires an active account. |
| RPC proxy | Method allowlist (25 read methods plus `sendTransaction` / `simulateTransaction`). Body ≤ 1.5 MB, batch ≤ 20. Per-IP budgets. Mainnet refused while disabled. Same-origin. Never signs. |
| Outbound webhooks | https only, port 443, no credentials in URL, no IP literals, internal names refused, redirects not followed, 10 s timeout. HMAC-signed with a per-endpoint derived secret. |
| Inbound copy-trade webhook | Off unless a 32+ character secret is set. Constant-time comparison (hashes compared with `timingSafeEqual`). Body only used to choose which followed wallets to re-read from chain. |
| Cron routes | Derived key in a header, constant-time comparison, refuse when no session secret is set. |
| Copy-trade executor / curve migrator | Mainnet refused in code (`MAINNET_AUTOMATION_ALLOWED`) whatever the variables say. Migrator on Mainnet only behind the launchpad Mainnet gate. |
| Secrets in repo | No secrets committed in this audit. Logs printed by the diagnostics workflow exclude author emails. The local test database is `localhost`. |

## Dependencies (`npm audit`, 2026-12-17)

- Production: 7 moderate, 0 high, 0 critical. All moderates are one chain: `stream-json ≤ 3.5` (DoS / prototype pollution in its streaming parser) ← `jayson` ← `@solana/web3.js` 1.x (← wallet adapters).
- `@solana/web3.js` requires only `jayson/lib/client/browser`. That client does not load `jayson/lib/utils.js`, the only file that requires `stream-json`. The vulnerable parser therefore never runs in this app.
- The upstream fix is `@solana/web3.js` 3.x, a major upgrade, not done.
- All dependencies: 11 moderate (the 7 above plus dev-only tooling such as `terser`).
- Rust: `cargo test --workspace --release` passed, 92 tests, 0 failed. One future-incompatibility warning (`proc-macro-error2`).

## Limits of this review (not verified)

- No live attack testing against production in this audit. The live probes on 2026-12-17 were functional: sign-in, CSRF, reserved-id abuse.
- Rust programs: tests run; no new line-by-line review in this audit (last review: F3).
- Client-side transaction inspection (`src/lib/client/verify-*`) was not re-reviewed in this audit.
- Webhook SSRF against DNS names that resolve to private addresses is not tested.
- No Content-Security-Policy changes or header review in this audit (see `docs/CSP_PLAN.md`).
- Rate-limit storage behavior under Workers isolate churn was not re-tested.
