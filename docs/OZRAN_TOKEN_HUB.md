# OZRAN Token Hub

The official page of $OZRN. Route: `/ozran` (the old `/ozrn` redirects permanently), in all seven languages.

| State | Answer (2026-12-24) |
|---|---|
| Implemented | Yes |
| Tested | Yes: unit, database, e2e and accessibility tests, listed below |
| Deployed | LIVE since 2026-12-23, in pre-launch mode. MAINNET DISABLED |
| Independently verified | **No.** Nobody outside this project has checked it |

$OZRN has no Mainnet token. The page is in its pre-launch mode: it shows no price, volume, holders or address, and Buy and
Sell are locked.

![The hub before launch, desktop](images/token-hub/desktop-en.jpg)

More pictures: [desktop, trading](images/token-hub/desktop-en-trade.jpg), [phone, Persian](images/token-hub/phone-fa.jpg),
[phone, trading](images/token-hub/phone-fa-trade.jpg).

## 1. Two modes

`NEXT_PUBLIC_OZRN_MINT` decides the mode when the site is built.

| | Before launch (mint not set) | After launch (mint set) |
|---|---|---|
| Address | "Not published yet" | The address, with copy and explorer links |
| Statistics, chart, trades, liquidity | "Not yet launched"; nothing is requested | Real data, each part with its own loading and error state |
| Launch plan | Place and date not decided, three steps | Only for a token created on pump.fun: link, share of the curve sold, or sold out: `OZRN_PUMPFUN_LAUNCH.md` |
| Tokenomics | The owner's plan of 2026-12-27 (`TOKENOMICS` in `src/lib/ozrn.ts`), marked as a plan: no token, no lock yet | The same text; change it to what was really done |
| Buy and Sell | Locked | Locked until all nine checks pass |

## 2. What opens Buy and Sell

The server decides (`ozrnState()` in `src/lib/server/ozrn.ts`); the browser only shows the result. All nine must be true. A
check that cannot be read counts as **not passed**.

| Check | Source |
|---|---|
| `mintSet` | `NEXT_PUBLIC_OZRN_MINT` is a valid address |
| `mainnet` | Mainnet is switched on for the site (off today) |
| `authorized` | `OZRN_TRADING_ENABLED` is `true`: the owner's decision |
| `mintOnChain` | The mint account exists on Mainnet, owned by SPL Token or Token-2022 (finalized) |
| `metadata` | Its on-chain symbol is `OZRN` |
| `noMintAuthority` | Nobody can create more |
| `noFreezeAuthority` | Nobody can freeze holders |
| `pool` | A pool with liquidity above zero |
| `route` | Jupiter gives a real quote for 0.01 SOL to this mint |

These values cannot be changed from the admin page, on purpose: changing them takes a reviewed commit or a deploy variable.
This lock covers the hub. The general swap page can trade any Mainnet token once Mainnet is on, as it does today.

## 3. Data sources

| Data | Endpoint | Source | Shared cache | If it fails |
|---|---|---|---|---|
| Launch state and mint facts | `/api/platform/ozrn` | Solana Mainnet RPC (with failover), DexScreener, Jupiter | 30 s | Checks become "unknown", trading locks |
| Price, market cap, liquidity, volume, holders | `/api/market/token/[mint]` | Jupiter and DexScreener | set by the market service | Error card with retry; no old or invented number |
| Chart | the token page's candle service | GeckoTerminal | set by the market service | Error card with retry |
| Latest trades | `/api/platform/ozrn/activity` | GeckoTerminal; incomplete rows are dropped | 60 s | Error card with retry |
| News | `/api/platform/announcements?topic=token` | OZRAN database, written by authorized admins | 60 s | Error card |
| Official links | `src/lib/site-content.ts`, plus extra links from the database | Code for the official accounts | 60 s | The official links still show |

Updates use polling with a shared cache (30-60 s). WebSockets were not added: one more paid connection for a page with few
visitors.

## 4. Admin

Admin → Content (`admin.settings.manage`, sign-in from the last 12 hours, every change in the audit log):

- announcements: draft, publish, archive; the server sets the date;
- extra community links: https only, and only on the expected host for each network.

Admin → OZRAN Token page (same permission, sign-in and audit log):

- a short development status (planned, in progress, completed) shown at the top;
- hide or show four sections: tokenomics, activity, utility, updates.

The status, the launch checks, Buy and Sell, the token facts, the official links and the safety text cannot be hidden.
Visitors see a change within a minute.

An admin cannot edit the mint, the checks, tokenomics, the official accounts, or any on-chain or market value.

## 5. Components

- New: `src/components/ozran/` (`hub`, `hero`, `market`, `trade-box`, `info`, `activity`, `section`),
  `src/components/community/` (`announcements`, `official-links`), `src/lib/server/ozrn.ts`, `src/lib/site-content.ts`,
  `src/lib/server/site-content.ts`, `src/lib/page-meta.ts`, `public/og/ozran-token.png`, the routes in section 3.
- Reused: wallet connection, swap form, token chart, market service, RPC failover, rate limits, audit log.
- Changed: `src/lib/ozrn.ts`, navigation, footer, home page teaser, sitemap. Removed: the old `/ozrn` page.
- Commits: `f146a25` (hub), `43a910b` (texts once an address is published), `c7a75a3` (French). Every changed file:
  `git diff --stat 03a8fbf..master-overhaul`.

## 6. Status of each part

| Part | Status |
|---|---|
| Wallet | Works on the page: connect, disconnect and account switch use the site's wallet layer. Tested with a simulated Phantom. A real Phantom on an iPhone signed in to the site on 2026-12-24; on this page itself it is NOT TESTED |
| Chart | Before launch: a notice. After launch: the token page's chart, line or candles |
| Buy and Sell | **Locked** |
| Sharing | Title, description, canonical address, languages, picture and JSON-LD; no price in any of them |

## 7. The 18 acceptance points

| # | Point | Result and evidence |
|---|---|---|
| 1 | Route loads | Pass: route check (`ROUTE_VERIFICATION.md`) |
| 2 | Own design | Implemented; whether it looks right is the owner's judgement |
| 3 | Logo and brand | Pass: the shared `LogoMark` |
| 4 | In the navigation | Pass: e2e "every menu leads to the hub" |
| 5 | Independent of Trade | Pass: own route, components and API |
| 6 | Sections work | Pass before launch. After launch: checked by hand-run script with simulated answers (all checks passed, not authorized, route unknown, every provider down; desktop and phone), because no token exists |
| 7 | No invented statistics | Pass: e2e, no figure and no market request before launch |
| 8 | No unverified address shown as official | Pass: e2e |
| 9 | Buy and Sell locked | Pass: e2e, and unit tests for each check |
| 10 | Wallet | Pass with a simulated wallet; a real iPhone signed in to the site, not on this page |
| 11 | Chart | Pass for the shared chart (`chart.spec.ts`); $OZRN itself has no data |
| 12 | Phone and desktop | Pass: e2e, no sideways scroll |
| 13 | Error and loading states | Pass: unit test with every provider down |
| 14 | Admin permissions | Pass: database and e2e tests (403 without the permission, with an old sign-in, or without the second factor when it is on) |
| 15 | Data sources documented | Section 3 |
| 16 | Security checks | Section 8; **no external audit** |
| 17 | Regression tests | Pass: `MASTER_REPORT.md` |
| 18 | Part of the site | Pass: home, menus, footer, community, roadmap, sitemap |

## 8. Security

- The mint is a build value, never read from a URL or a request, so a link cannot make the page show another token.
- A provider being down closes trading; it never opens it.
- Third-party numbers are labelled with their source; on-chain facts come from the chain.
- The swap form keeps its existing protections: transaction inspection, simulation, slippage limit, explicit fee consent,
  and the wallet's own confirmation.
- Announcement text is shown as plain text. Links to unexpected hosts are refused by the server.
- Known limit: `pool` accepts any liquidity above zero. Before launch, agree on a minimum with the owner.

## 9. Launch steps (each needs the owner's approval)

A launch on pump.fun is on hold: `OZRN_PUMPFUN_LAUNCH.md`. The steps below also open Buy and Sell on this page.

1. Finish the Mainnet blockers in `MASTER_REPORT.md`.
2. Launch the token; publish the address on the official channels.
3. Compare the tokenomics in `src/lib/ozrn.ts` with what was really minted, sent and locked, and correct the text.
4. Set the repository variable `OZRN_MINT`, deploy, and check the page: facts visible, trading still locked.
5. Compare the address on the page with the one in the wallet that launched it.
6. Set `OZRN_TRADING_ENABLED` to `"true"` in `wrangler.jsonc` and deploy. Trading opens only if all nine checks pass.

To close trading again, remove `OZRN_TRADING_ENABLED` and deploy.

## 10. Limitations

- The live mode has never run with a real $OZRN token.
- Holders, volume and trades depend on third parties and may lag or be missing.
- Native speakers have not reviewed the seven translations.

## Since 2026-12-26

- The home page has a $OZRN part near the top: "not launched yet" and a warning about fakes; with a token address set, the whole
  address with a copy button.
- `/ozran` has a share button for the official page.
