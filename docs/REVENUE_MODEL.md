# Revenue model

2026-12-25. What OZRAN can sell without launching $OZRN, what it costs the customer, and what has to happen first.
Basis: [COMMERCIAL_READINESS_AUDIT.md](COMMERCIAL_READINESS_AUDIT.md) (the numbers CR-01 to CR-24 refer to it). Nothing here is a forecast, and no figure is invented: amounts
are read from the live settings, the blockchain or a named source.

## 1. Where it stands

| Fact | Value |
|---|---|
| Real income so far | **0 SOL** |
| Fee wallet on Mainnet | 0 SOL, 0 transactions |
| Services that can take a payment from end to end | 1: token creation (tested on Devnet, never with real money) |
| Prices set today | Token creation 0.05 SOL; swaps with SOL on one side 0.3 %; bonding curve 0 |
| Price of SOL used below | $62.10 (CoinGecko, 2026-12-25 10:14 UTC) |

**What does not count as income:** test SOL on Devnet, customers' own money, account rent, network fees, Metaplex and Jupiter fees, fees of token creators, and any sale of $OZRN.

## 2. What the customer pays today for one token

| | Standard token (SPL) | Token-2022 |
|---|---|---|
| OZRAN fee | 0.050000 | 0.050000 |
| Metaplex fee | 0.010000 | none |
| Account rent | 0.003188 | about 0.0022 |
| Network fee | 0.000010 | 0.000010 |
| **Total** | **0.063198 SOL, about $3.92** | **about 0.0522 SOL, about $3.24** |
| Goes to OZRAN | $3.11 | $3.11 |

The site shows all of this before signing (CR-09, corrected). The price is fixed in SOL, so its value in dollars moves with the market: check it regularly.

**Comparison.** Web articles name 0.05 to 0.5 SOL for similar tools, mostly 0.1 SOL and more once extras are added. The sources are blogs and competitors, so this is a hint, not proof. It suggests that
0.05 SOL is at the low end and that the price is not the obstacle.

## 3. Possible income, one by one

| Source | Who pays | Price now | What exists | What is missing | Legal weight | Order |
|---|---|---|---|---|---|---|
| **Token creation** | Token creators | 0.05 SOL | Everything, on Devnet | Steps 1 to 4 of the audit's list | Lower than the others, still needs a check | **1** |
| **Swap fee** | Traders | 0.3 % of the SOL side | Built for Jupiter and Raydium pools | A legal check, one real swap as a test (CR-05, CR-06, CR-07 and CR-14 are corrected); whether OZRAN's own transfer next to the swap fits Jupiter's terms (its referral fee gives the site 80 % and keeps 20 %; a second way lets the site add its own fee) | Medium: may count as a financial service | **2** |
| Token management (mint more, revoke, edit) | Token creators | Free | Works | A price and consent step, if the owner wants one | As token creation | Later, or keep free as part of the purchase |
| Sponsored placement | Projects | None | Table and labelled display | Order, price, review, payment, end date | Advertising rules; must stay labelled | 3 |
| API plans | Developers | Free | Keys, limits, webhooks | Plans, payment, usage count; right to resell provider data | Data licences | 4 |
| Paid analysis (more reports, history, export) | Traders, projects | Free | Tools work | Accounts with a plan, payment, commercial data licence | Data licences | 4 |
| Bonding curve fee | Traders | 0 | In the Devnet program | External audit (price page and receipts: done, CR-18) | High | Not before the audit |
| Launchpad listing or share of a sale | Projects | Free | Sales on Devnet | External audit, legal opinion | **Highest** | Not before both |
| Copy trading | Traders | No own fee | Devnet only | External audit, legal opinion | High: may count as investment service | Not before both |
| Setup help or a branded copy of the platform, by normal invoice | Businesses | None | Nothing in the code is needed | A legal entity, contract, invoice | Normal business rules | Possible at any time, owner's choice |

## 4. Costs and break-even

Monthly costs are public list prices or estimates from [COSTS.md](COSTS.md), not offers. **Nothing was bought.**

| Setup (each line adds to the one before) | Per month | Tokens a month to cover it | or SOL swaps a month to cover it |
|---|---|---|---|
| Hosting, paid plan | about $5 | 2 | $1,700 |
| + database, paid plan | about $24 | 8 | $8,000 |
| + market data with a commercial licence | about $59 | 20 | $20,000 |
| + Solana access, paid plan | about $108 | 35 | $36,000 |
| + e-mail service | about $128 | 42 | $43,000 |

Not included: lawyer, accountant, taxes, work time, three hardware wallets (about $80 to $200 each), domain (about $10 to $15 a year), external audit (usually $10,000 to $60,000 and more, only for launchpad,
curves and trading vault).

One sale costs OZRAN almost nothing, because the customer pays network fee and rent. The lasting cost is hosting: picture and details of every token have to stay online for good (CR-20).

**Demand is unknown.** Today there are 10 accounts and 6 test tokens. The table says how many sales are needed, not how many will come.

## 5. Recommended first offer

**Token creation on Mainnet, one price, nothing else.** Reasons:

- It is the only service with price, consent, payment, check, receipt and recovery in place.
- It uses only established programs (Solana's token programs and Metaplex), not OZRAN's own unaudited ones.
- OZRAN never holds the customer's money.
- Payment and delivery happen in the same transaction, so "paid but not delivered" cannot happen on the blockchain side.
- The free tools (Launch Simulator, Trust Score, scanner) bring visitors and need no change.

After it works with real customers, add the swap fee. Do not start with subscriptions: they need a new billing system, and there is no sign yet that somebody wants to pay monthly.

## 6. Rules to keep

1. **No paid influence on results.** Trust Score, scanner and ranking must never depend on a payment. Paid places are labelled.
2. **No promise of profit**, no "safe" or "guaranteed" token.
3. **The full price before signing**, including fees of others.
4. **One receipt for each fee.** No receipt, no fee.
5. **Test and real money never in one total.**
6. **A price change** is announced, logged and never applied to a transaction that has started.
7. **$OZRN is not a source of income** in this model.

## 7. Figures to watch once payments are real

All of them can be read from existing data, except those marked *new*.

- Paid tokens per week, income in SOL, income in dollars (Admin → Revenue).
- Started but not paid creations, and why (rejected, too little balance, failed).
- Fees received on the blockchain against receipts written (the fee scan adds missing receipts, CR-07).
- Tickets about payments, answer time, refunds (recorded in Admin → Revenue).
- Monthly costs against income: the expenses page exists.

## Sources

Search results of 2026-12-25; the pages themselves could not be opened from the test environment, so confirm them before a decision.

- Prices of similar tools: [DEV Community comparison](https://dev.to/jumpbit/cheapest-solana-token-creator-005-sol-vs-03-sol-full-breakdown-55pc) (written by a competitor), [startupik.com](https://startupik.com/cost-to-launch-a-token/)
- CoinGecko: [pricing](https://www.coingecko.com/en/api/pricing), [commercial and custom licences](https://support.coingecko.com/articles/1043089972-what-are-the-differences-between-commercial-and-custom-licenses)
- Jupiter: [pricing](https://developers.jup.ag/pricing), [migration from the keyless address](https://developers.jup.ag/docs/portal/migration), [fees of integrators](https://dev.jup.ag/docs/swap/add-fees-to-swap)
- DEX Screener: [API terms](https://docs.dexscreener.com/api/api-terms-and-conditions)
- Helius: [plans](https://www.helius.dev/pricing)

Read directly from the blockchain: Metaplex fee, rent and network fee (Devnet creation `4fcA8kyj…` in [EVIDENCE.md](EVIDENCE.md), and a Mainnet transaction of 2026-12-25 in slot 485760224), fee wallet balance.
