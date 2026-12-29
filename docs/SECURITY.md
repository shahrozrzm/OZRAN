# Security

This document describes OZRAN's threat model, the controls in the code, and what operators must add in production. Report vulnerabilities privately to the address in `SECURITY_EMAIL` (shown on `/contact`), or as a support ticket with the category Security. `/.well-known/security.txt` points there; renew its `Expires` line before 2027-12-01.

## 1. Principles

1. **Non-custodial.** OZRAN never requests, receives, stores or logs seed phrases or private keys. There is no API field for them. The server returns unsigned transactions; only the user's wallet signs.
2. **The server trusts the chain, not the browser.** Any record with financial meaning is written only after the server reads the confirmed transaction or account from Solana: token creations, swaps, authority changes, vault registrations and proposals.
3. **No browser-supplied money values.** Swap quotes are re-fetched on the server. Fees are computed on the server from `PlatformFee` rows, and are zero when unset. The amount the user signs is the amount that was built server-side and simulated.
4. **Least privilege.** Admin capabilities are fine-grained permissions grouped into roles. Every admin API checks its permission on the server, and every denial is logged.

## 2. Authentication and sessions

- **Wallet sign-in (Sign-In-With-Solana style).**
  - The server issues a single-use nonce message (`WalletSignature`, with a short expiry). The wallet signs it, and the server verifies the ed25519 signature.
  - The nonce is burned atomically (`usedAt`), so replays fail. Signing the message authorises no transaction.
- **Google sign-in.** OAuth 2.0 authorisation code flow with `state` and PKCE. Google accounts can be linked to the same user. A Google identity is known by its `sub`, never by its address alone: an address whose account already has another Google identity does not open that account.
- **Linking.** The request to link a wallet or a Google account is kept for the account that made it; an answer that arrives in another account is refused. The owner gets a security notice.
- **Session storage.** Sessions are random tokens. Only a hash is stored (`Session.tokenHash`), and the cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- **Session lifetime.** 30 days from the sign-in, not extended by use. Users can revoke individual sessions or all others in Settings. Suspending a user revokes all of their sessions.
- **Login monitoring.** Successful and failed sign-ins are recorded (`LoginEvent`) and deleted after 90 days. Sign-ins from a new device notify the user (`SECURITY_ALERT`).

## 3. Request protection

- **CSRF.** Every mutating API request must come from the app's own origin (`route()` → `assertSameOrigin`), and requests the browser marks as cross-site are rejected. A Playwright test covers this.
- **Validation.** All input is parsed with zod schemas. Text is length-limited and stripped of control characters. Addresses are validated as base58 public keys.
- **Rate limits** on authentication, uploads, market and RPC proxies, transaction building and project creation.
  - Two stages (`src/lib/server/rate-limit.ts`): an in-memory check per instance, then one atomic upsert in the shared Postgres table `RateLimitBucket`, so every Worker instance counts against the same window.
  - High-volume read prefixes (market, chart, quote, search, similar, network, rpc reads, order lists) stay per instance: they protect upstream APIs, not accounts or funds. `rpc-send` and `rpc-gpa` are shared.
  - If the database is unreachable the per-instance limit still applies (fail-open to stage 1) and one error is logged. `RATE_LIMIT_STORE=memory` turns the shared stage off.
  - Tested in `tests/integration/rate-limit-shared.db.test.ts` (shared window across instances, 20 concurrent hits → exactly 10 allowed, window rollover, read prefixes never written).
- **RPC proxy.** `/api/rpc/{network}` forwards only an allow-list of read methods. It cannot send transactions or sign anything, and RPC API keys stay on the server.
- **Uploads.** File type is detected from magic bytes; only PNG, JPEG, WebP and GIF are accepted (no SVG). The limit is 2 MB, files get random names, and they are served with their sniffed content type and `Content-Security-Policy: default-src 'none'; sandbox`. With object storage the bucket stays private and its keys are server-only.
- **Headers.**
  - `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups` and HSTS.
  - A CSP: `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; script-src-attr 'none'` (dev adds `'unsafe-eval'`). Scripts in HTML attributes never run. Scripts can only load from this origin. `'unsafe-inline'` remains because Next.js streams inline bootstrap scripts; removing it needs per-request nonces, which force dynamic rendering of every page and bypass the static page cache, so it is a separate, approved-only change.
  - A full `script-src`/`connect-src` policy is **not** set, because wallet extensions and provider endpoints vary. Add one at the edge once the production provider list is final.
- **CSV exports** guard against formula injection: cells starting with `= + - @` are prefixed.

## 4. Transactions

- **Token creation.**
  - The mint keypair is generated in the browser and used once.
  - The server prepares the metadata URI and the fee. After the user signs and submits, the server verifies: signer, payer, fee transfer to the configured treasury, mint owner, decimals, supply, authorities, metadata URI and immutability.
  - Authorities are never revoked automatically.
- **Swaps.** The server re-quotes, builds the transaction, and checks the fee payer. The client simulates before signing. Recorded amounts come from the confirmed transaction's balance changes, never from the client.
- **Limit orders.** The server relays an already-signed transaction to Jupiter. It cannot modify it, because any change would invalidate the signature.
- **Vaults.**
  - The server builds unsigned Squads instructions only for a linked wallet that is a member with the required permission.
  - Registering a vault requires on-chain proof of membership. Watch-only entries are labelled and are never treated as vaults.
- **Mainnet.** Mainnet must be enabled by the operator (`NEXT_PUBLIC_ENABLE_MAINNET`), each service on it must be opened by name (`NEXT_PUBLIC_MAINNET_SERVICES`, checked on the server), and the user must choose Mainnet explicitly, with a confirmation step.

## 5. Data and privacy

- Stored: profile, settings, linked public addresses, verified transaction records, security events and the audit log. No keys, no seed phrases, no wallet passwords.
- Market requests are proxied through the server, so user IP addresses are not shared with data providers.
- Wallet analysis shows public on-chain data only and makes no identity claims.
- Launchpad submissions record which version of the Launchpad Project Terms the owner accepted, and when (`Project.termsVersion`, `termsAcceptedAt`, audit meta).
- The installable app (service worker) caches only hashed static build files, icons and an offline page. It ignores `/api/*`, non-GET requests and every other origin (RPC, Jupiter, wallets), so no balances, quotes, sessions or transactions are ever stored in the browser cache.

## 6. Administration

- Twelve permissions are grouped into roles: Super Admin, Moderator, Finance, and custom roles.
- Ready-made roles (`src/lib/auth/permissions.ts`):
  - **Super Admin:** every permission, kept complete automatically.
  - **Moderator:** view users, restrict or suspend ordinary accounts, answer support tickets, view and review projects, read the audit log. No fees, settings, launches, reports or roles, and it cannot restrict another admin.
  - **Finance:** fees, expenses and financial reports.
- A ready-made role that already exists in the database is never changed automatically when its preset changes. The roles tab shows when a role differs from its preset; a role manager can apply the preset, and the change is audited like any other role edit.
- Safeguards:
  - Admins cannot change their own status or role.
  - Only role managers can restrict another admin.
  - The Super Admin role cannot be edited or deleted.
  - A role cannot drop `admin.roles.manage` from the role of the person editing it.
- **Fees:**
  - Only fees wired into a real flow can be set.
  - Limits: at most 10 SOL, or 500 bps.
  - A treasury is required before a fee can be enabled.
  - Changes are logged as `critical`.
- **Second factor (optional, per administrator).** Admin → Admin sign-in turns on an authenticator app (RFC 6238, 6 digits, 30 s).
  - While it is on, every admin API and every staff view refuses a session until a code is given, and asks again after 12 hours.
  - A code works once, also when two requests arrive together. Guesses are limited to 10 in 15 minutes and 40 a day per account.
  - The secret is encrypted with a key derived from `SESSION_SECRET` and bound to the account. Eight recovery codes are shown once; only hashes are kept.
  - A Super Admin can remove another administrator's second factor. The person is told, and the audit log marks it critical.
  - It is not forced. It protects against a stolen session or a phished signature, not against a stolen phone and wallet together. A hardware wallet is still recommended (H-2).
- **Roadmap changes** need `admin.settings.manage`. A finished status needs an https link; anything that holds funds cannot be finished before the external audit is. A change cannot be edited or deleted.
- **Configuration and abuse signals** are for reading only. No secret value and no network address leaves the server, and nothing is blocked automatically.
- **Audit trail.** Every admin action, permission denial and export is written to `AuditLog` with actor, target, IP and details. The log can be exported to CSV.
- **Revenue.** Reports count only platform fees verified on-chain as paid to the treasury. User swap volume is labelled as activity, never revenue.

## 7. Known gaps and operator responsibilities

- **Rate limiting:** shared across instances since 2026-12-10. Edge (WAF) limits are still recommended against volumetric floods, which an application limiter cannot absorb.
- **Full CSP** (`script-src`, `connect-src`): set it at the edge for your final provider list.
- **Uploads** need a persistent volume, `STORAGE_DRIVER=db` (the Cloudflare default, tested against Postgres) or `STORAGE_DRIVER=s3` with a private bucket (see DEPLOYMENT.md). The S3 driver has not yet been run against a real S3 server.
- **Launchpad contributions** are intentionally disabled. A sale program must be independently audited before it is enabled.
- **Independent review.** The code has not had an external security audit. Commission one before handling significant mainnet value.
- **Legal pages** are drafts pending counsel review.
- **Dependency advisories.** `npm audit` reports advisories only in transitive packages (`bigint-buffer` via `@solana/spl-token`, `uuid`/`jayson` via `@solana/web3.js`, wallet-adapter sub-packages, `effect` via the Prisma CLI). The "fixes" npm suggests are major downgrades, so they are tracked rather than forced. None of these packages receives user-controlled buffers on the server; re-check after each Solana SDK release.
- **Untrusted links.** Every URL that comes from token metadata, DEX pairs or project pages goes through `safeHref` (http/https only) before it is rendered as a link.


## Trusted Types, report-only (2026-12-10)

- **What is sent:** in production, every page sends `Content-Security-Policy-Report-Only: require-trusted-types-for 'script'`, plus a reporting endpoint.
  On `next-release` (not deployed) only Chromium browsers get it (BUG-027).
- **Effect:** nothing is blocked yet. Supporting browsers (Chrome, Edge) report DOM sinks that turn strings into HTML or script.
- **Endpoint:** `POST /api/csp-report`.
  - It needs no session and deliberately skips the origin check, because browsers send reports without one.
  - It is rate-limited (20 per minute per IP) and capped at 16 KB.
  - It stores at most 5 entries per request, in the error log as source `csp`.
  - It keeps only the directive, the sink name, the script path and the page path. It never keeps the script sample, query strings or fragments.
- **Plan and next step:** `docs/CSP_PLAN.md`.
- **Tests:** `tests/unit/csp-report.test.ts`.

## Fee treasury lock (2026-12-10)

Fees are paid only to `PLATFORM_FEE_TREASURY` or an address in `FEE_TREASURY_ALLOWLIST` (both GitHub variables):

- the admin API refuses any other address;
- a stored row outside the lock falls back to the main treasury.

With neither variable set (development), the lock is inactive. Tests: `tests/integration/fee-treasury-lock.db.test.ts`.

## Open findings (2026-12-10)

The ranked list is in `docs/MAINNET_READINESS_REPORT.md` §2:

- H-1: Mainnet swap treasury pointed at the old wallet (fixed by the treasury lock);
- H-2: a single admin key could redirect fees (treasury lock added; the hardware wallet is still open);
- H-3: the program upgrade authority is a single key;
- H-4: no independent audit;
- M-1: Hyperdrive cache delayed session and role revocation (caching now off);
- M-2 to M-7, and the Low findings.

Incident steps are in `docs/OPERATIONS.md` §4.
