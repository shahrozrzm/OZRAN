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
| V10 | Pool **buy with the 0.3 % OZRAN fee**, Devnet | Yes: `tests/integration/trade-record-pool.db.test.ts` | ✅ on chain, 2026-12-27 09:15 UTC, desktop Chrome: `3GvPvGsw2LA789ymuR5cL6oNV51wWSzh65NCdvc51Mq4xTuURdoVvc6rzE9qy53Fi7TB4s5Vf2WHLS1JteLzQDaT`, fee 0.000026895 SOL to `DrQADo…`. Receipt page not looked at | Buy on `/fa/app/trade` (Devnet) with more than 0.3 SOL. Check the review shows the OZRAN fee, the tx has a transfer to `DrQADo…`, and a receipt appears |
| V11 | Mainnet smoke tests M1–M7 (small amounts) | n/a | ⬜ | `docs/MAINNET_DEPLOYMENT.md` §0 and §6. **Owner's own wallet only** |
| V12 | Admin panel on a phone | Yes: permission matrix 48/48 | ⬜ | Open `/fa/app/admin`; change nothing; check that pages load |
| V13 | Right-to-left layout (fa, ar) on a phone | Partly: page crawl screenshots | ⬜ | Browse the main pages in Persian on a phone |

## Phantom, step by step

For BUG-025. Write down the phone model, system version, Phantom version, time and result of each step. No recovery phrase is
ever needed; stop if anything asks for one.

**iPhone, Safari**

1. Safari → Settings → Clear history and website data (or a private tab). Open the site; do not sign in yet.
2. Tap Connect → Phantom. Expected: the Phantom app opens and names the site.
3. Approve. Expected: Safari comes back with "connected" and your short address.
4. Tap the sign button. Expected: Phantom shows a readable text with the site's name, and no transaction or fee.
5. Approve. Expected: back in Safari, signed in. ✅ Done once on 2026-12-24 05:52 UTC.
6. Reload the page, then close Safari completely, wait a minute and open the site again. Expected: still signed in.
7. Sign out. Repeat steps 2 to 4 and **refuse** the signature. Expected: a clear message, not signed in, and a way to try again.
8. Repeat steps 2 and 3, wait more than 15 minutes, then sign. Expected: a message that the link expired, and a new start works.
9. In Phantom's own browser, open the site and sign in. Expected: no switching between apps.
10. If Phantom shows an error, note its code and try both offered buttons.

**Desktop, Chrome with the Phantom extension**

11. Connect and sign in; refuse once first. Expected: the same results as in steps 5 and 7.
12. Change the account in Phantom. Expected: the site does not silently act for the old account.

**Android, Chrome:** steps 1 to 9.

## Sign-in from the iPhone's home screen (HS-1)

Live since 2026-12-25 08:22 UTC. Private Relay (iCloud+) off, Wi-Fi unchanged throughout.

1. Open OZRAN from its icon on the home screen (no address bar) and sign out.
2. Connect wallet → **Connect with Phantom**. Approve in Phantom.
3. Safari opens and names the OZRAN app on this phone. Tap **Sign in with Phantom** and approve.
4. Safari says that you can go back to the app. Open OZRAN from its icon.
5. **Pass:** within a few seconds the app says "Signed in" and shows your wallet, without another tap.
6. Once more with Private Relay on, if you have it. **Pass:** either signed in, or a clear message that offers Phantom.

| Date | iPhone and iOS | Step 5 | Step 6 |
|---|---|---|---|
| 2026-12-25 | the owner's iPhone, version not recorded | Pass | Not done |

## Transactions with a real phone wallet (PH-1)

Devnet only: the network name on the page must be **Devnet**, and in the wallet too (Phantom → Settings → Developer Settings →
Testnet Mode → Solana Devnet). Use a wallet with test SOL only. Stop if the wallet names Mainnet or an amount you did not enter.

State on 2026-12-27: first try blocked by Phantom (BUG-090); the purchase of 09:15 UTC came from a desktop browser. **Not done on a phone yet.**

1. iPhone, Phantom's own browser: open the site, sign in, go to Trade, choose Devnet and a Devnet pool or curve.
2. Enter a small amount (0.05 test SOL) and tap buy. Expected: Phantom shows the same amount and network.
3. **Refuse.** Expected: the site says it was refused; nothing is recorded; you can try again.
4. Repeat and approve. Expected: "confirmed", a link to the explorer (Devnet), and one new row in the Transaction Center.
5. Repeat, and close the page right after approving. Open the site again after 2 minutes. Expected: the row is there, once.
6. The same from Safari instead of Phantom's browser. Expected: works, or a clear message to open the page in Phantom.

## Solflare (SF-1)

7. iPhone or Android: tap Connect → Solflare. Expected: the Solflare app opens this site in its own browser.
8. Connect, sign the text, reload the page. Expected: still signed in with the same address. Sign out works.
9. Steps 2 to 4 above with Solflare set to Devnet.
10. Desktop with the Solflare extension: connect, refuse once, then sign.

Write down for each step: phone, system version, wallet version, time (UTC), result. The time lets the server logs be checked.
