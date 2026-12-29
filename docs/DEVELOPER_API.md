# Developer API, webhooks and referral tracking

Added 2026-12-16 (mission phase 8). Code: `src/lib/server/api-keys.ts`, `src/lib/server/webhooks.ts`, `src/lib/server/referrals.ts`, routes under `src/app/api/v1`, `src/app/api/me/{api-keys,webhooks,referrals}`, UI at `/app/developer` and `/app/referrals`. Migration: `prisma/migrations/20261216162433_developer_api_webhooks_referrals`.

## 1. API keys

| Item | Value |
|---|---|
| Format | `ozr_` + 32 random bytes, base64url (47 characters). Shown **once** at creation. |
| Storage | SHA-256 of the key (`ApiKey.keyHash`) and a 10-character display prefix. The key itself is never stored or logged. |
| Scopes | `account:read`, `transactions:read`, `creator:read`. **All read-only.** No scope can create, sign or send a transaction, so a leaked key cannot move funds. |
| Endpoints | `GET /api/v1/me`, `GET /api/v1/me/transactions?before=&limit=`, `GET /api/v1/me/creator` |
| Auth | `Authorization: Bearer ozr_…` only. A session cookie never authenticates `/api/v1`, so these routes cannot be called cross-site with a user's session. Keys cannot create or revoke keys (that needs a signed-in session). |
| Limits | 120 requests a minute per key; at most 10 active keys per account; 10 key creations an hour. |
| Expiry | 30, 90 or 365 days, or none. Expired and revoked keys answer 401 immediately. |
| Audit | `user.api_key.created` and `user.api_key.revoked` in the hash-chained audit log (prefix and scopes, never the key). |
| Account deletion | Keys are deleted with the account. |

## 2. Webhooks

| Item | Value |
|---|---|
| Events | `token.created` (a token creation OZRAN verified on chain), `curve.migrated` (a curve created by one of the account's verified wallets reached its pool), `webhook.test` (manual). |
| Request | `POST`, JSON body `{ id, type, createdAt, data }`, headers `OZRAN-Event`, `OZRAN-Event-Id`, `OZRAN-Signature: t=<unix>,v1=<hex>` and `User-Agent: OZRAN-Webhooks/1`. |
| Signature | `v1 = HMAC-SHA256(secret, "<t>.<raw body>")`. Receivers should compare in constant time, reject `t` older than 5 minutes and ignore an `OZRAN-Event-Id` they already processed. |
| Secret | Not stored. Derived as `HMAC(SESSION_SECRET, "ozran-webhook:<endpointId>:<secretVersion>")`, shown once at creation and after a rotation. **Changing `SESSION_SECRET` changes every webhook secret** (as it already changes sessions and the cron key); owners must then copy new secrets by rotating. |
| Dedupe | `(endpointId, eventId)` is unique, so an event is queued at most once per endpoint. A delivery can still arrive twice if the receiver processed it but timed out, so receivers must dedupe on the event id. |
| Delivery | The Worker's every-minute job calls `/api/cron/webhooks` (cron key required), which sends up to 25 due deliveries. Each delivery is claimed with a conditional update first, so overlapping runs never send it twice at once. |
| Retries | 6 attempts: immediately, then after 1 min, 5 min, 30 min, 2 h and 12 h (about 15 h in total). Then the delivery is `failed`. |
| Auto-off | After 20 failed deliveries in a row the endpoint is switched off with a reason; switching it on again clears the streak. |
| Timeouts | 10 s per attempt. The receiver's response body is never read or stored; only the HTTP status and a short error are logged. |
| SSRF | https only, default port only, no credentials in the URL, no IP literals (decimal, hex and IPv6 forms are normalised by the URL parser and refused), no `localhost`, `.local`, `.internal` and similar names, and redirects are not followed (3xx counts as a failure). |
| Limits | 5 endpoints per account, 10 creations an hour, 10 test sends a minute. |
| Log | The last 50 deliveries per endpoint: event, status, attempts, HTTP status, error, time. |

**Residual risk:** a public host name that resolves to a private address (DNS rebinding) is not resolved and checked before sending. On Cloudflare Workers, outbound `fetch` cannot reach private networks or the cloud metadata service, which limits the impact; if the app is ever moved to a server with a private network, add a resolve-and-check step before each send.

## 3. Referral tracking

- **Tracking only.** Nothing is paid, credited or promised for an invitation, and the UI says so. Any reward programme needs the owner's explicit approval and a legal review before it is built.
- Each account gets an 8-character code from an alphabet without look-alike characters. The link is `/?ref=CODE` on any page.
- Middleware stores a valid code in the first-party `ozran_ref` cookie (HttpOnly, SameSite=Lax, Secure on https, 30 days). The first code is kept: a later link does not overwrite it. The cookie is listed in the cookie policy.
- When a **new** account is created (wallet or Google sign-in), the code is attached once (`Referral.referredId` is unique). Unknown codes, self-referral and deleted referrers are ignored, and a referral problem never blocks sign-up.
- The referrer sees only totals (all time, last 30 days) and dates, never who signed up. The new account's audit log records `user.referred`.

## 4. Tests

- `tests/unit/webhooks-referrals.test.ts`: URL policy (12 refused forms), secret derivation and rotation, signature verification, backoff schedule, key format, referral code parsing.
- `tests/integration/developer-api.db.test.ts`: key shown once and never listed, 401 without, with a wrong, revoked or expired key, 403 on a missing scope, a cookie alone refused on `/api/v1`, only the owner's data, 10-key cap; webhook URL refusals, other users' endpoints hidden, dedupe, signed delivery verified with the shown secret, `redirect: manual`, retry schedule, final failure, auto-off and re-enable; referral attach once, self and unknown ignored, counts only.
- `tests/e2e/developer.spec.ts`: create, use and revoke a key in the browser; webhook secret shown once, local URL refused, test delivery logged; `?ref=` cookie set and credited on a real sign-up; fa/ar at 360 px.
