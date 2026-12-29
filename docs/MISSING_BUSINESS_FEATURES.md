# Missing business features

2026-12-25. What a business that takes money needs and OZRAN does not have yet. Found in the [commercial readiness audit](COMMERCIAL_READINESS_AUDIT.md); the numbers CR-01 to CR-24 refer to it.
This is a list, not an order to build: each item needs the owner's yes.

**Built since (release of 2026-12-25):** MB-06, MB-07, MB-12, MB-13, MB-15, MB-16, MB-18, MB-19, MB-20, MB-21. **Code part built:** MB-09 (record of refunds; the rule is open),
MB-10 (message to staff, receipt number, link; the answer time is open), MB-17 (credit; the keys are open). The tables below show the state before. Details: [audit, section 12](COMMERCIAL_READINESS_AUDIT.md#12-what-was-corrected-afterwards).

**Size:** S = a few files, no database change. M = database change or several pages. L = a new part of the system.
**Who:** Owner = decision, account or setting. Code = programming. Lawyer = text or answer from a lawyer. Cost = needs money.

## A. Before the first real payment

| ID | Missing | What exists already | Who | Size |
|---|---|---|---|---|
| MB-01 | A named seller with address and registration, on receipts, terms and contact page (CR-02) | The fields exist and are empty | Owner, Lawyer | Setting |
| MB-02 | Legal answer: may the service be sold, to whom, with which tax | List of questions in [LAUNCH_ROADMAP.md](LAUNCH_ROADMAP.md), section 3 | Lawyer, Cost | - |
| MB-03 | Fee wallet with several signers and hardware wallets (CR-03) | Multisig vaults work in the product; a rehearsal guide exists ([SQUADS_OWNER_REHEARSAL.md](SQUADS_OWNER_REHEARSAL.md)) | Owner, Cost | Setting |
| MB-04 | Own domain, active and final (CR-20) | Prepared on a branch, not live | Owner, Code | S |
| MB-05 | Hosting and database for paying visitors (CR-04) | Free plans | Owner, Cost | Setting |
| MB-06 | One release switch for each Mainnet service (CR-15) | One switch for all of them | Code | S |
| MB-07 | Full price: Metaplex fee, right network fee, total, value in dollars (CR-09); right row on the price page (CR-08) | A cost table without total | Code | S |
| MB-08 | First real payment as a test, and its proof (CR-01) | Checklist for Devnet in [MANUAL_VERIFICATION.md](MANUAL_VERIFICATION.md) | Owner, separate approval | - |

## B. Before the public can pay

| ID | Missing | What exists already | Who | Size |
|---|---|---|---|---|
| MB-09 | Refunds: a rule, a way to ask, a record of what was paid back, and the paying transaction (CR-12) | One sentence in the terms | Owner, Lawyer, Code | M |
| MB-10 | Support that answers: message to staff for each ticket, answer time, receipt number in the ticket, link from the contact page (CR-12) | Ticket system with internal notes and a count in the admin overview | Code, Owner | S |
| MB-11 | Mail to customers: receipt, ticket answer, change of terms | Mail code, no mail service | Owner, Cost | Setting |
| MB-12 | Account deletion that keeps the privacy promise; time limits for sign-in records and IP addresses (CR-10) | A deletion that leaves several tables | Code | M |
| MB-13 | Report a token, picture or project; removal by staff with a log entry (CR-11) | Promised in the rules; staff can hide curves and refuse projects | Code | M |
| MB-14 | Complete legal texts: law and disputes, age, ending an account, withdrawal, privacy rights, providers (CR-16) | Terms, privacy, risk, cookies, use rules, launchpad terms | Lawyer, Code | S |
| MB-15 | Bookkeeping: value in dollars when paid, own number series for real receipts, search by wallet, number and signature, payments on the customer page (CR-13) | Ledger, CSV, expenses, monthly totals | Code | M |
| MB-16 | Alert when a fee reaches the wallet and no receipt exists (CR-07) | A manual check that every receipt is backed by a transaction, but not the other way round | Code | S |
| MB-17 | Rights to use market data commercially, with the credit shown (CR-17) | Free keys | Owner, Cost, Code | S |

## C. Before the swap fee is switched on

| ID | Missing | What exists already | Who | Size |
|---|---|---|---|---|
| MB-18 | Receipt for every swap fee, also without sign-in or with a closed page (CR-07) | Receipt written by the open page of a signed-in customer | Code | M |
| MB-19 | Right fee display and right MAX button on Mainnet (CR-05, CR-06) | The pool form does it right | Code | S |
| MB-20 | Swap fee in "Transactions" and in the "fees" report; test and real SOL apart in Creator Studio (CR-13, CR-14) | Data is in the ledger | Code | S |
| MB-21 | Stored agreement or terms version for swaps (CR-23) | Stored for token creation | Code | S |

## D. For a subscription business

None of this exists. It is a new part of the system and should wait until customers ask for it.

| ID | Missing | Why it is needed | Size |
|---|---|---|---|
| MB-22 | Plans with limits and prices | Today every account has the same rights | M |
| MB-23 | Order: what was bought, by whom, for how long, state, receipt | A receipt proves a payment, not a running service | M |
| MB-24 | Monthly payment. SOL cannot be collected automatically. Ways: prepaid months in SOL or USDC (simplest), an advance permission for a token such as USDC (needs its own safety design), or a payment provider | A provider must accept this kind of business and the seller's country | L |
| MB-25 | Invoices with tax | Business customers need them | M |
| MB-26 | Reminder, grace time, downgrade, cancel | Customers must be able to leave | M |
| MB-27 | Usage count for API keys and paid reports | Limits exist per minute, not per month | M |
| MB-28 | Payment in USDC | A price in dollars that does not move with SOL | M |

## E. Growth, later

| ID | Missing | What exists already | Size |
|---|---|---|---|
| MB-29 | Order page for sponsored placements with review, price, end date and label (CR-19) | Table and labelled display | M |
| MB-30 | Discount codes, bundles (for example creation with later changes) | Nothing | M |
| MB-31 | Export of receipts, analysis and Trust Score reports for customers | Trade history as CSV, single receipt as PDF | S |
| MB-32 | Team accounts for agencies | One person per account | L |
| MB-33 | Rewards for referrals | Counting only. Rewards need a legal check | M |

## F. Not recommended now

- **Card payments** before the seller, tax and refund questions are answered.
- **Launchpad fees, curve fee, paid copy trading** before the external audit and a legal opinion.
- **Holding customer balances** ("OZRAN credit"): it would end the no-custody design and bring new duties.
- **Paid influence on Trust Score, ranking or reviews.**
- **Income from $OZRN.** It is not part of this plan, and its launch gate stays closed ([RELEASE_READINESS_MATRIX.md](RELEASE_READINESS_MATRIX.md), gate C).

## Smallest useful package

MB-01 to MB-08 make the first real payment possible. MB-09 to MB-17 make it fair and safe for strangers. That is one product, one price, no subscription.
