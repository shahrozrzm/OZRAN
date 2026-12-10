# Security

This document describes OZRAN's threat model, the controls in the code, and what operators must add in production. Report vulnerabilities privately to the address in `SECURITY_EMAIL` (shown on `/contact`).

## 1. Principles

1. **Non-custodial.** OZRAN never requests, receives, stores or logs seed phrases or private keys. There is no API field for them. The server returns unsigned transactions; only the user's wallet signs.
2. **The server trusts the chain, not the browser.** Any record with financial meaning is written only after the server reads the confirmed transaction or account from Solana: token creations, swaps, authority changes, vault registrations and proposals.
3. **No browser-supplied money values.** Swap quotes are re-fetched on the server. Fees are computed on the server from `PlatformFee` rows, and are zero when unset. The amount the user signs is the amount that was built server-side and simulated.
4. **Least privilege.** Admin capabilities are fine-grained permissions grouped into roles. Every admin API checks its permission on the server, and every denial is logged.

## 2. Authentication and sessions

- **Wallet sign-in (Sign-In-With-Solana style).**
  - The server issues a single-use nonce message (`WalletSignature`, with a short expiry). The wallet signs it, and the server verifies the ed25519 signature.
  - The nonce is burned atomically (`usedAt`), so replays fail. Signing the message authorises no transaction.
- **Google sign-in.** OAuth 2.0 authorisation code flow with `state` and PKCE. Google accounts can be linked to the same user.
- **Session storage.** Sessions are random tokens. Only a hash is stored (`Session.tokenHash`), and the cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- **Session lifetime.** 30-day sliding expiry. Users can revoke individual sessions or all others in Settings. Suspending a user revokes all of their sessions.
- **Login monitoring.** Successful and failed sign-ins are recorded (`LoginEvent`). Sign-ins from a new device notify the user (`SECURITY_ALERT`).

## 3. Request protection

- **CSRF.** Every mutating API request must come from the app's own origin (`route()` → `assertSameOrigin`), and requests the browser marks as cross-site are rejected. A Playwright test covers this.
- **Validation.** All input is parsed with zod schemas. Text is length-limited and stripped of control characters. Addresses are validated as base58 public keys.
- **Rate limits** on authentication, uploads, market and RPC proxies, transaction building and project creation.
  - The limiter is in-memory and per instance, which is enough for a single instance.
  - With several instances, add edge rate limiting (CDN or WAF) or a shared store.
- **RPC proxy.** `/api/rpc/{network}` forwards only an allow-list of read methods. It cannot send transactions or sign anything, and RPC API keys stay on the server.
- **Uploads.** File type is detected from magic bytes; only PNG, JPEG, WebP and GIF are accepted (no SVG). The limit is 2 MB, files get random names, and they are served with their sniffed content type and `Content-Security-Policy: default-src 'none'; sandbox`. With object storage the bucket stays private and its keys are server-only.
- **Headers.**
  - `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` and HSTS.
  - A CSP: `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'` (dev adds `'unsafe-eval'`). Scripts can only load from this origin. `'unsafe-inline'` remains because Next.js streams inline bootstrap scripts; removing it needs per-request nonces, which force dynamic rendering of every page and bypass the static page cache, so it is a separate, approved-only change.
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
- **Mainnet.** Mainnet must be enabled by the operator (`NEXT_PUBLIC_ENABLE_MAINNET`) and chosen explicitly by the user, with a confirmation step.

## 5. Data and privacy

- Stored: profile, settings, linked public addresses, verified transaction records, security events and the audit log. No keys, no seed phrases, no wallet passwords.
- Market requests are proxied through the server, so user IP addresses are not shared with data providers.
- Wallet analysis shows public on-chain data only and makes no identity claims.
- Launchpad submissions record which version of the Launchpad Project Terms the owner accepted, and when (`Project.termsVersion`, `termsAcceptedAt`, audit meta).
- The installable app (service worker) caches only hashed static build files, icons and an offline page. It ignores `/api/*`, non-GET requests and every other origin (RPC, Jupiter, wallets), so no balances, quotes, sessions or transactions are ever stored in the browser cache.

## 6. Administration

- Twelve permissions are grouped into roles: Super Admin, Moderator, Finance, and custom roles.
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
- **Audit trail.** Every admin action, permission denial and export is written to `AuditLog` with actor, target, IP and details. The log can be exported to CSV.
- **Revenue.** Reports count only platform fees verified on-chain as paid to the treasury. User swap volume is labelled as activity, never revenue.

## 7. Known gaps and operator responsibilities

- **Rate limiting** with multiple instances: add an edge or shared limiter.
- **Full CSP** (`script-src`, `connect-src`): set it at the edge for your final provider list.
- **Uploads** need a persistent volume, or `STORAGE_DRIVER=s3` with a private bucket (see DEPLOYMENT.md).
- **Launchpad contributions** are intentionally disabled. A sale program must be independently audited before it is enabled.
- **Independent review.** The code has not had an external security audit. Commission one before handling significant mainnet value.
- **Legal pages** are drafts pending counsel review.
- **Dependency advisories.** `npm audit` reports advisories only in transitive packages (`bigint-buffer` via `@solana/spl-token`, `uuid`/`jayson` via `@solana/web3.js`, wallet-adapter sub-packages, `effect` via the Prisma CLI). The "fixes" npm suggests are major downgrades, so they are tracked rather than forced. None of these packages receives user-controlled buffers on the server; re-check after each Solana SDK release.
- **Untrusted links.** Every URL that comes from token metadata, DEX pairs or project pages goes through `safeHref` (http/https only) before it is rendered as a link.
