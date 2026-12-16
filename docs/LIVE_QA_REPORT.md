# Live Devnet QA report

**Status: IN PROGRESS — paused at Phase G for owner decisions (BUG-001 deploy, BUG-002 hosting plan).**
Target: https://ozran.nova-eb45ca.workers.dev · Branch `claude/ozran-build` (live) · QA branch `claude/live-qa`
(pushing it does not deploy). Every result below was executed on 2026-12-16 unless marked otherwise.

## Phase A — deployment and environment ✅ (with findings)
| Check | Result | Evidence |
|---|---|---|
| Latest commit on `claude/ozran-build` | `facfec4` (2026-12-16 21:39 UTC) | `git fetch`, GitHub API |
| Live Worker build | `facfec454c2e` = latest commit | `/api/health` |
| Database | ready, ~50 ms | `/api/health?ready=1` |
| Mainnet | disabled (`mainnetEnabled:false`) | `/api/health` |
| Devnet RPC from the browser proxy | works (getSlot 200) | `/api/rpc/devnet` |
| Devnet RPC from the server | **down** → BUG-001 | `/api/status` |
| Daily DB backup | fails every day: `BACKUP_PASSPHRASE` secret not set | `db-backup.yml` runs 14–16 Dec |
| GitHub uptime monitor | scheduled every 15 min, actually ran ~1–2×/day (GitHub schedule throttling) | run history |
| Security scans | last run ✅ (2026-12-16) | `security-scans.yml` |

## Phase B — authentication and wallet ✅ (live)
Live API sign-in with a dedicated throwaway test wallet (`DhL5u1SN…pNsg`, key kept outside the repository): **16/16 checks
passed** — SIWS message names domain, nonce and address; signature from another key rejected; nonce burned after a failed
attempt and after success (no replay); same wallet → same account (no duplicate user); cross-origin POST refused (403);
invalid address 400; session cookie HttpOnly + Secure + SameSite=Lax; logout clears the session; a logged-out cookie is
revoked server-side.
Wallet UI on the live site (`wallets.spec.ts`, fake Wallet-Standard Phantom, desktop Chromium): **5 passed, 1 failed** — the
failure was the test's hard-coded `localhost` (BUG-003, test fixed). Real Phantom extension / phone app: **not tested**
(cannot run here) — owner manual test.

## Phase C — token creator (Devnet, latest code) ✅ on-chain, ❌ live API blocked by BUG-001
CI workflow `devnet-evidence` (mode token) on `claude/live-qa` (run 49916120727): **102 PASS, 0 FAIL**. Real Devnet
transactions for SPL Token and Token-2022: create (0.05 SOL fee to the Devnet treasury), mint more, make metadata immutable,
revoke mint authority; the server verifiers accept the real transactions and reject 6 kinds of false claims each.
Independently re-checked on Devnet: create `LvYTPs6J…` and revoke `41wzrej2…` are `finalized`, `err: null`; Token-2022
mint `4fh5QvMj…` has mint and freeze authority `None`.
Not yet done: creation through the live website UI (needs Devnet SOL in the test wallet — the RPC faucet is closed — and
the BUG-001 deploy, because the live server verifies creations over RPC).

## Phase G — admin, API, security ⚠️ partial (live, interrupted by BUG-002)
Passed on live: admin role creation refused for a normal user (403); `/api/v1/me` without a key 401; a session cookie
alone does not authenticate `/api/v1` (Bearer only); another user cannot revoke my API key (404) or read my webhook
deliveries (404); webhook URL policy refused all 10 unsafe targets (http, localhost, 127.0.0.1, 169.254.169.254,
10.x, ::1, credentials in URL, hex IP, metadata.google.internal, .local); revoking a session signs that device out;
security headers present (HSTS, nosniff, X-Frame-Options, Referrer-Policy, CSP + report-only CSP, Permissions-Policy).
Not conclusive: admin endpoint sweep, API key create/use/revoke, webhook create/delete — most requests failed with
Cloudflare 1102 (69 retries in one run). Live testing paused to avoid adding load. To be re-run after BUG-002.

## Phases D, E, F, H, I, J
Not started on live yet (D/E/F depend on BUG-001 deploy and Devnet SOL; all depend on BUG-002 for reliable results).
