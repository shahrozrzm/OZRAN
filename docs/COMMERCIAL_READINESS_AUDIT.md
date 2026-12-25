# Commercial readiness audit

2026-12-25. Question: can the platform, as it is, earn real money as a Solana service business without launching $OZRN?

Audit only. No application code was changed, no token was created, no transaction was signed or sent, nothing was bought, and Mainnet stayed off.
Companion documents: [REVENUE_MODEL.md](REVENUE_MODEL.md) (what can be sold and for how much) and
[MISSING_BUSINESS_FEATURES.md](MISSING_BUSINESS_FEATURES.md) (what has to be built).

**Update, same day:** the corrections in the code (section 11, step 3) are made. Sections 1 to 11 are left as they were found; [section 12](#12-what-was-corrected-afterwards) says what
changed. The answer in section 1 stays **no**: the points of the owner and the lawyer are open.

## 1. Answer

**No, not today.** OZRAN has earned 0 SOL. The fee wallet on Mainnet has no balance and no transaction.

- **What is there:** one service that can be paid for from end to end, token creation. The customer sees the price, agrees to the exact amount, pays inside the
  same transaction that delivers the token, and gets a receipt that the server checked on the blockchain. This part is well built and tested on Devnet.
- **What stops real income:** Mainnet is switched off, the seller is not named anywhere, the fee wallet is a single key, and hosting, database and market data
  run on free plans. The market data already refuses some requests.
- **What is not there:** plans, subscriptions, orders, invoices, refunds. OZRAN can become a pay-per-use service with limited work. It is not a subscription
  (SaaS) business, and becoming one means building a billing system.

The shortest honest way to a first real payment is to sell **token creation only**, with everything else on Mainnet kept off. Section 11 lists that work in order.

## 2. How it was checked

Checked: commit `96583a3` (branch `claude/final-stabilization`) and the live site, build `6e5b1c347a99`. Both have the same
payment code, and so has the release of 2026-12-25 10:36 UTC (`43bb656`).

| Mark | Meaning |
|---|---|
| **T** | Tried in this audit on a local copy with a local test database |
| **A** | Covered by the project's automated tests, all run again on 2026-12-25 |
| **C** | Read from the blockchain (read only) |
| **L** | Read on the live site or in the public deploy log |
| **R** | Read in the code only, not run |
| **S** | Web search result. The provider's own page could not be opened from here, so confirm it before relying on it |

Automated tests: 898 unit and integration tests passed, 1 skipped, 0 failed; 383 browser tests passed, 0 failed. Firefox and Safari engines:
[run 51767237542](https://github.com/shahrozrzm/OZRAN/actions/runs/51767237542), success.

**Never tested by anyone:** a payment with real money. Every payment so far was test SOL on Devnet.

## 3. The ten questions

| # | Question | Short answer |
|---|---|---|
| 1 | Token Creator and Token Management | Both work on Devnet. Creation can be charged for, management is free |
| 2 | Payment, checkout, billing, subscriptions | Only one-off fees paid in SOL. No checkout, billing or subscription exists |
| 3 | Can users buy, pay, see their orders? | Pay: yes, for token creation. Orders do not exist; receipts, "My tokens" and "Transactions" cover part of it |
| 4 | Dashboards, accounts, customer workflows | Complete for daily use. Account deletion, support and contact have gaps (CR-10, CR-12) |
| 5 | Are prices clear and right? | The OZRAN fee is right. The customer's total is shown about 15 % too low, and two pages contradict what is charged (CR-05, CR-08, CR-09) |
| 6 | Analytics, Launch Simulator, Trust Score, other tools | Working and free. None can be sold today, because nothing separates a paying customer from a free one |
| 7 | What is complete, partial, broken, simulated, missing | Section 4 |
| 8 | Income without $OZRN | Token creation first, swap fee second. See [REVENUE_MODEL.md](REVENUE_MODEL.md) |
| 9 | Minimum changes for safe payments | Section 11 |
| 10 | Security, legal, operations | Sections 7 to 9 |

## 4. Feature matrix

"Complete" means: built end to end and its automated tests pass. It does not mean "used with real money"; nothing was.

### Selling and payment

| Feature | State | Evidence |
|---|---|---|
| Token creation with a fee, Devnet | **Complete** | A, C: Devnet creations of 2026-12-09 paid exactly 0.05 SOL each ([EVIDENCE.md](EVIDENCE.md)) |
| Token creation with a fee, Mainnet | **Built, switched off, never used** | L: the last deploy ran without `ENABLE_MAINNET` |
| Agreeing to the exact price | **Complete** for token creation; for swaps the fee is shown but no agreement is stored | T, A |
| Receipts | **Complete** for token creation, **partial** for swaps (CR-07) | T |
| Price page | **Broken** in one row (CR-08), otherwise complete | T, L |
| Swap fee on Mainnet (Jupiter) | **Partial**: charged correctly, but shown and calculated wrongly around it (CR-05, CR-06, CR-07); switched off | T |
| Swap fee on Devnet pools | **Complete** except the receipt gap CR-07; test SOL only | A |
| Token management: mint more, revoke, make immutable, edit details | **Complete**, free of charge | A, C |
| Order history | **Partial**: receipts, tokens and transactions, but no order | T |
| Checkout, plans, subscriptions, billing, invoices, coupons, refunds | **Missing** | R: no model, page or route |
| Income ledger, expenses, CSV for the operator | **Complete** for what is recorded; the "fees" report is **partial** (CR-13) | T |
| Sponsored placements | **Partial**: database table and labelled display, but nothing can create or sell one (CR-19) | R |

### Customers

| Feature | State | Evidence |
|---|---|---|
| Sign-in with a wallet or Google | **Complete** | A, L: both are offered on the live site |
| Dashboard, portfolio, profit and loss, transactions | **Complete**; the transaction list leaves out swap fees (CR-14) | A, T |
| Profile, settings, sessions, sign-in history | **Complete** | A |
| Deleting the account | **Broken**: part of the data stays and alerts keep firing (CR-10) | T |
| Notifications in the app and on the device | **Complete** | A |
| E-mail | **Missing** in practice: the code exists, no mail service is set | L |
| Support tickets | **Partial** (CR-12) | T |
| Contact page | **Partial**: no address, no link to the tickets (CR-12) | T, L |

### Tools

| Feature | State | Commercial use today |
|---|---|---|
| Launch Simulator, curve simulator | **Simulated by design**, clearly labelled, complete (A) | Free, no sign-in. Good for attracting visitors |
| Trust Score | **Complete** for Mainnet tokens; on Devnet some factors have no data (A) | Free, 10 reports a minute for each visitor. Must stay independent of payments |
| Analytics: own activity and market | **Complete**, view only (A) | Free, no export |
| Token and wallet scanner, portfolio risk | **Complete** (A) | Free |
| Market data | **Partial**: 10.7 % of requests were refused in the last measured day (BUG-019) | Must be solved before charging for anything built on it |
| Developer API keys and webhooks | **Complete** (A) | Free. 120 requests a minute, no plans, no usage bill |
| Referrals | **Tracking only**, no rewards, by design (A) | None |
| Limit orders, recurring buys | **Built for Mainnet only**, switched off, never used with a real order. Tests cover the pages, not an order | No OZRAN fee |
| Copy bot | **Devnet only**; the paper mode is a simulation by design (A) | None |
| Launchpad sales, bonding curves | **Devnet only**. Mainnet needs an external audit first (A) | Sales: no fee. Curves: fee possible, now 0, not on the price page (CR-18) |
| Multisig vaults (Squads) | **Complete** on Devnet (A) | No OZRAN fee |
| $OZRN page | Information only, buying locked (A) | Not part of this audit |

## 5. How a payment works today

1. The visitor fills in the six steps. The price is visible before signing in (T).
2. The customer ticks a box with the exact amount and a link to Terms, section 7. The server compares that amount with the current price. If it changed, the request is
   refused and the customer is asked again (A).
3. The wallet shows one transaction with the token and a separate transfer to the fee wallet. If it fails, the OZRAN fee is not taken. The network fee can still be due, which the
   consent text leaves out ("nothing is charged").
4. The server reads the transaction from the blockchain and checks signer, token, supply, rights, details and fee before it records the creation and writes the receipt (A).
5. If the page was closed after signing, the server finds the transaction itself and finishes the record (A, and one live Devnet test, BUG-005).

Controls that are in place and worth keeping: the price comes from the server; the fee wallet is fixed in the deployment and in the browser code, so an administrator cannot
redirect fees to another wallet; one payment can confirm only one creation; price changes are logged; the administrator area needs a recent sign-in and a second factor when it is set up; user funds are never held.

## 6. Findings

**Blocker:** before the first real payment. **High:** before the public can pay. **Medium / Low:** soon after.

| ID | Level | Finding | Evidence |
|---|---|---|---|
| CR-01 | Blocker | No real payment is possible or was ever made. Mainnet fee wallet: 0 SOL, 0 transactions | C, L |
| CR-02 | Blocker | The seller is not named. Company name, address, registration, support and security address are all empty in the live settings; receipts say "not a tax invoice" | T, L |
| CR-03 | Blocker | The fee wallet is an ordinary single-key address. Whoever loses or leaks that key loses all income (register: H-2, H-3) | C |
| CR-04 | Blocker | Free hosting (10 ms per request, BUG-002), free database allowance (BUG-022) and refused market data (BUG-019) are not a basis for paying customers | [RELEASE_READINESS_MATRIX.md](RELEASE_READINESS_MATRIX.md) |
| CR-05 | High | The Mainnet swap form shows "OZRAN fee (0.3%) 0.003 SOL" and right below it "OZRAN fee None" | T: `src/components/trade/swap-form.tsx:213-214` |
| CR-06 | High | The MAX and percent buttons of the Mainnet swap ignore the OZRAN fee. From about 3.4 SOL upwards MAX asks for more than the wallet holds, so the swap is refused. No money is lost | T, calculated: `swap-form.tsx:190`; the pool form does it right (`devnet-trade.tsx:339`) |
| CR-07 | High | A swap fee gets a receipt only if the customer is signed in and the page stays open until the end. Otherwise the fee is paid but appears in no receipt and in no income figure. The price page and Terms promise a receipt for every fee | T: `/api/trade/record` answers 401 without sign-in; R: `devnet-trade.tsx:220` |
| CR-08 | High | The price page says swaps on Devnet are "Not charged". The site charges 0.3 % there (test SOL) | T, L: `src/app/[locale]/(site)/fees/page.tsx:40` |
| CR-09 | High | The cost table for a new token is incomplete (section 6.1) | T, C: `src/components/tokens/create-wizard.tsx:398-412` |
| CR-10 | High | Deleting an account leaves settings, support tickets, price alerts, device registrations and sign-in records behind, and an old price alert still sends a message. The privacy policy says settings are removed and security records are kept for a limited time; nothing removes them | T: `src/app/api/me/route.ts:18-39` |
| CR-11 | High | The rules say OZRAN may remove content and that projects have a report button. There is no report button, and no function to remove a hosted picture or token text | R: `src/lib/server/storage.ts:21` can only store and read |
| CR-12 | High | Support: nobody is told when a ticket arrives; a ticket cannot name a receipt; refunds are recorded nowhere; the contact page shows no address and does not link to the tickets | T, L |
| CR-13 | Medium | Operator's figures: the "fees" report counts token creation only; income cannot be searched by wallet or receipt number; the customer page shows no payments; no value in a currency is stored; test and real receipts share one number series | T, R: `src/app/api/admin/reports/route.ts:51-53`, `prisma/schema.prisma:835` |
| CR-14 | Medium | Customer's figures: "Transactions" shows no OZRAN fee for a swap, and Creator Studio adds test SOL and real SOL into one total | T: `src/lib/server/tx-center.ts:66,74`; R: `src/lib/server/creator-studio.ts:33` |
| CR-15 | Medium | One setting opens every Mainnet service at once: token creation, swaps, limit orders, recurring buys, vaults, copy following. The pause buttons are an emergency stop, not a way to release services one by one | R |
| CR-16 | Medium | The legal texts miss points a paying customer needs (section 8) | L, R |
| CR-17 | Medium | Terms of the data providers for a commercial site are not settled (section 9) | S |
| CR-18 | Medium | The bonding curve can take a platform fee (now 0) that is missing from the price page, the fee settings and the receipts | R |
| CR-19 | Medium | Sponsored placements can be shown but not ordered, priced or created | R: `prisma/schema.prisma:1258` |
| CR-20 | Medium | Every token carries the site's address for its picture and details, for ever. The one-time fee has to pay for permanent hosting, and the address must be final before the first paid token (section 6.2) | R: `src/lib/server/token-creations.ts:12` |
| CR-21 | Low | While the fee wallet is empty, swap fees under 890,880 lamports are skipped. The network's real minimum today is 329,600 | C: `src/lib/trade/swap-fee.ts:19` |
| CR-22 | Low | Two older documents disagree with the code: `COSTS.md` section 1 (swap fee) and `LAUNCH_ROADMAP.md` section 2 ("already live" on Mainnet) | R |
| CR-23 | Low | The version of the terms is stored for token creation, not for swaps | R |
| CR-24 | Low | The public repository has no licence file, so it is not stated what others may do with the code | R |

### 6.1 The customer's real price (CR-09)

For the standard token type (SPL), in SOL:

| Row | Shown | Real |
|---|---|---|
| Account rent | 0.003373 | 0.003188 |
| Network fee | 0.000005 | 0.000010 (two signatures) |
| Metaplex fee | "may charge its own protocol fee", no amount | **0.010000** |
| OZRAN fee | 0.05 | 0.050000 |
| Total | not shown (rows add up to 0.053378) | **0.063198** |

The Metaplex amount was read from a Devnet creation of this project and from a Mainnet transaction of 2026-12-25 (slot 485760224): exactly 10,000,000 lamports above the rent, both times.
For Token-2022 there is no Metaplex fee; the real total is about 0.0522 SOL. No amount is shown in dollars or another currency.

### 6.2 Order matters: address first, then sales (CR-20)

The address of the site is written into each token on the blockchain. A token made immutable can never get a new one. So the own domain has to be active before the first paid token, and the old
address has to stay online for the tokens that already carry it. One more point for the day of the change: a creation signed before the change and checked after it would be marked as failed, because the
server compares it with the new address (`token-creations.ts:29`). This is corrected on the domain branch, with a test, and goes live together with the new address.

## 7. Security for taking money

| Topic | State |
|---|---|
| Price manipulation, redirected fees, double use of one payment | Covered by server checks and tests |
| Custody | OZRAN never holds customer money, which removes the largest risk |
| Fee wallet | **Not ready** (CR-03): use a multisig whose signers are hardware wallets, and test one outgoing payment before selling |
| Administrator access | Roles, log with hash chain, sign-in not older than 12 hours, second factor. The second factor is optional per administrator; make it a rule for everyone who can change prices |
| External audit | Needed for OZRAN's own programs (launchpad, trading vault), H-4. Token creation and Jupiter swaps do not use them. The owner's rule asks for an audit before Mainnet in general, so offering token creation earlier would need the owner's explicit decision |
| Backups | Daily, encrypted, restore tested |
| Watching payments | On Mainnet a falling fee wallet raises an alert. There is no alert for "fee arrived without a record" (CR-07) |
| Open items of the register | M-6 (rate rule), GH-1 (branch protection), TG-2, S-5, S-6: see [OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md) |

## 8. Legal disclosures

Not legal advice. A lawyer has to say whether the service may be offered at all from the operator's country and to which customers. The questions are in
[LAUNCH_ROADMAP.md](LAUNCH_ROADMAP.md), section 3.

| Topic | Now |
|---|---|
| What the fee pays for, when it is due, no charge on failure | **Good**: Terms section 7, price page, consent text |
| Refunds | Stated: "Once the service has been delivered, the fee is not refundable, except where the law requires otherwise." No way to ask for one is described |
| Risks, no custody, no advice | **Good** |
| Who the seller is | **Missing** (CR-02) |
| Applicable law, disputes, complaints | **Missing** |
| Minimum age, ending an account | **Missing** |
| Right of withdrawal for consumers, where it exists | **Missing** |
| Privacy: responsible person, legal basis, rights of the user, how long data is kept, names of hosting and database providers | **Missing**; market data providers are named |
| Keeping the privacy promise on deletion | **Not met** (CR-10) |
| Reporting and removing content, copyright complaints | Promised, **not built** (CR-11) |
| Countries that may not be served, sanctions | A general sentence only; nothing is checked |
| Tax: invoices, VAT, value in a currency | **Missing** |

## 9. Operations

| Need | State |
|---|---|
| Hosting that carries paying visitors | **No** (Free plan). A purchase the owner has declined so far |
| Database with guaranteed hours and longer restore window | **No** (Free plan) |
| Market data | CoinGecko: its support pages say commercial use needs a paid plan (S), and no page shows the credit with a link. Jupiter: the site uses the older address without a key, which Jupiter is replacing (S); it still answered on 2026-12-25. DEX Screener: commercial use allowed, but not for a competing product (S) |
| Solana access (RPC) | Free key. The provider recommends a paid plan for production (S) |
| E-mail to customers | **Not set** |
| Uptime alerts | The outside monitor reaches the owner on Telegram; the site's own alert is confirmed too (TG-1, 2026-12-25) |
| Support hours, answer time, who answers | **Not defined** |
| Bookkeeping | Ledger and CSV in SOL exist; value in a currency and invoices do not |
| Test copy for rehearsals | Prepared, not created ([STAGING.md](STAGING.md)) |
| Incident plan | Exists ([INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md)); it has no part about payments or refunds |

## 10. Not checked

- Any real payment, limit order or recurring buy on Mainnet.
- How many customers would buy, and at what price. There is no data: the public statistics show 10 accounts and 6 test tokens.
- Laws, licences and taxes of any country.
- The full terms of the providers (marked S).
- Solflare, Android and hardware wallets with a real device.

## 11. Minimum work to become commercially operational

Scope: token creation on Mainnet, paid in SOL. Everything else on Mainnet stays off. $OZRN is not needed.

**Step 1. Decisions of the owner. Nothing else makes sense before them.**

1. Ask a lawyer: may this service be sold, by whom, to whom, with which tax. Decide who the seller is.
2. Decide on the external-audit rule for token creation alone (section 7).
3. Approve or refuse the monthly costs for hosting and database (numbers in [REVENUE_MODEL.md](REVENUE_MODEL.md)).

**Step 2. Settings and accounts. No programming.**

4. Make the own domain active and final (CR-20).
5. Create the fee wallet as a multisig with hardware wallets, test it, put a small balance in it, and set it as the fee wallet (CR-03, CR-21).
6. Fill in seller name, address, registration, support and security address (CR-02).
7. Move hosting and database to plans that fit paying visitors; settle the CoinGecko and Jupiter keys (CR-04, CR-17).

**Step 3. Small corrections in the code, each with a test.**

8. A separate Mainnet switch for each service, so that only token creation opens (CR-15).
9. Full price for the customer: Metaplex fee, right network fee, total, value in dollars (CR-09), and the wrong row on the price page (CR-08).
10. Account deletion that removes what the policy says (CR-10).
11. Report link, and removal of pictures and texts by staff with a log entry (CR-11).
12. Support: message to staff for each ticket, address and ticket link on the contact page, receipt number in a ticket, record of refunds (CR-12).
13. Bookkeeping: value in dollars at the time of payment, own number series for real receipts, search by wallet and number (CR-13).
14. New legal texts from the lawyer, in the site's languages (CR-16).

**Step 4. Proof before opening.**

15. Rehearse on a test copy, including load.
16. One real token creation paid by the owner (about 0.0632 SOL), with a separate approval. Check wallet, receipt, ledger, report and explorer against each other. Then one refund as an exercise.
17. A few invited paying customers first, then everyone.

**Later, in this order:** the swap fee (after CR-05, CR-06, CR-07, CR-14 and a legal check), then sponsored placements, then paid plans for the API and the analysis tools.

## 12. What was corrected afterwards

Release of 2026-12-25; the deploy and its live check are recorded in [PRODUCTION_MONITORING_REPORT.md](PRODUCTION_MONITORING_REPORT.md). Everything was tested locally, with a local database and simulated wallets.
**No payment with real money was made, so no payment path is proven on Mainnet.**

| ID | State | What it does now |
|---|---|---|
| CR-05, CR-06 | Corrected | The Mainnet swap form shows one OZRAN fee, and MAX and the percent buttons keep room for it |
| CR-07 | Corrected | A fee gets its receipt without sign-in too, and a scan of the fee wallet finds fees whose page was closed |
| CR-08, CR-18 | Corrected | The price page shows the real rate on both networks, and the curve fee (still 0) |
| CR-09 | Corrected | Metaplex fee, network fee, total and the value in dollars before signing |
| CR-10 | Corrected | Deleting an account removes what the privacy policy says. Sign-in records and IP addresses are kept for 90 days. Accounts closed earlier are finished by the daily run |
| CR-11 | Corrected | Report button on projects, launches and tokens; staff can remove texts and pictures, with a log entry and 30 days to undo. A token itself stays on the blockchain |
| CR-12 | Corrected in the code | Message to staff for each ticket, receipt number in a ticket, record of refunds, ticket link on the contact page. **Open:** the addresses (CR-02), an answer time, a refund rule |
| CR-13, CR-14 | Corrected | All fees in the report, search by number, wallet and transaction, payments on the customer page, dollar value at payment, own numbers for real receipts, test and real SOL apart. Older receipts have no dollar value |
| CR-15 | Corrected | Each Mainnet service opens on its own; none is open |
| CR-17 | Partly | The list of major assets credits CoinGecko with a link. **Open:** keys and terms of the providers |
| CR-21, CR-23 | Corrected | The network's present minimum is asked; the version of the terms is stored with every receipt |
| CR-22 | Corrected | `COSTS.md`, `LAUNCH_ROADMAP.md` |
| CR-01 to CR-04 | **Open, owner** | First payment, seller, fee wallet, hosting |
| CR-16 | **Open, lawyer** | Only wrong facts in the texts were corrected |
| CR-19 | Later | Sponsored placements are a new feature |
| CR-20 | Waiting | Own domain, prepared on its branch |
| CR-24 | **Open, owner** | Licence of the code |
