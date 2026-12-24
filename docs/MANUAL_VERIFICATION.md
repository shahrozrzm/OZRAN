# Manual verification checklist

These checks need a real person, device or account. They **cannot** be proven by the automated suites.

How to read the table:

- **Simulated** means an automated test covers the logic without the real outside party: a forged OAuth response, a generated keypair instead of Phantom, or no real push service. Probe results: `qa-audit/2026-12-10/round4/`.
- **Real** means someone has done it on a real device and recorded the result in `docs/EVIDENCE.md`.

Fill in the "Real" column only with a date, the device and a link or screenshot.

| # | Check | Simulated (automated) | Real (owner) | How to do it |
|---|---|---|---|---|
| V1 | Google sign-in | Partly: API probe refuses a forged OAuth `state`; the real Google exchange is not testable without Google | ⬜ | Sign in with Google on `/fa/auth` (desktop and phone). Sign out. Sign in again; the same account must open |
| V2 | Phantom browser extension: connect + sign-in (SIWS) | Yes: API probe AUTH-01/02/03 (valid signature, cookie flags, replay refused) with a generated keypair, not Phantom | ✅ partly: owner signed on Devnet on 2026-12-10 (token, pool, swap) | Connect, sign the message, confirm you are signed in. Reject the signature once: you must stay signed out |
| V3 | Phantom mobile (deep link / in-app browser) | Simulated only (`tests/e2e/wallets.spec.ts`) | ✅ partly: owner, iPhone Safari with the Phantom app, 2026-12-24 05:52 UTC (logs: run 51521485293). Android and Phantom's own browser ⬜ | On a phone, open the site, tap Connect → Phantom. It must return to the site and sign in. Test inside Phantom's own browser too |
| V4 | Session revocation | Yes: API probe (revoked session → 401; another user cannot revoke yours) | ⬜ | Sign in on phone and computer. In `/fa/app/settings` (sessions), revoke the phone. On the phone, reload: you must be signed out. It should take effect on the next request (Hyperdrive caching is now off). Record how long it takes |
| V5 | Web push on a real phone | Yes: `tests/unit/web-push.test.ts`, `tests/e2e/push.spec.ts` (no real push service) | ⬜ | Install the PWA (Android Chrome or iOS 16.4+ home screen). Allow notifications. Create a price alert that will fire. The notification must arrive with the app closed |
| V6 | Email (verification, alerts) | No real sending is possible without Resend | ⬜ **blocked**: needs a domain and Resend | After setting `RESEND_API_KEY`/`EMAIL_FROM`, trigger an email and check inbox and spam |
| V7 | Token creation, Devnet | Yes: Devnet evidence workflow (51/51) | ✅ 2026-12-10, tx `4oyuEAh4…`, receipt OZR-000001 | — |
| V8 | CPMM pool creation, Devnet | Yes: unit tests | ✅ 2026-12-10, tx `3vHv8M5H…` | — |
| V9 | Pool sell, Devnet | Yes | ✅ 2026-12-10, tx `2bmGHAKW…` (before the pool fee existed) | — |
| V10 | Pool **buy with the 0.3 % OZRAN fee**, Devnet | Yes: `tests/integration/trade-record-pool.db.test.ts` | ⬜ | Buy on `/fa/app/trade` (Devnet) with more than 0.3 SOL. Check the review shows the OZRAN fee, the tx has a transfer to `DrQADo…`, and a receipt appears |
| V11 | Mainnet smoke tests M1–M7 (small amounts) | n/a | ⬜ | `docs/MAINNET_DEPLOYMENT.md` §0 and §6. **Owner's own wallet only** |
| V12 | Admin panel on a phone | Yes: permission matrix 48/48 | ⬜ | Open `/fa/app/admin`; change nothing; check that pages load |
| V13 | Right-to-left layout (fa, ar) on a phone | Partly: page crawl screenshots | ⬜ | Browse the main pages in Persian on a phone |
