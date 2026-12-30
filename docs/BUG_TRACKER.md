# Bug tracker (live Devnet QA)

**Current status of every issue: [OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md).** This page keeps the history.

Started 2026-12-16. Each entry: reproduction, root cause, fix, regression test, status. Statuses: OPEN, FIXED (branch),
FIXED (deployed), WON'T FIX, NOT A BUG. "Deployed" only after the live Worker reports the fixing commit.

| ID | Severity | Area | Title | Status |
|---|---|---|---|---|
| BUG-001 | Critical | Server RPC | Every server-side Solana RPC call fails on Cloudflare Workers | **FIXED (deployed)** — owner-approved deploy of 1f0e296, 2026-12-16 ~22:30 UTC |
| BUG-002 | P1 | Hosting | Requests fail with Cloudflare error 1102 (CPU limit) | Code fixes deployed; **the Free plan's limit remains**. 0 stopped requests in the 10 h to 2026-12-24 09:21 UTC, at very low traffic ([FINAL_RELEASE_VERIFICATION.md](FINAL_RELEASE_VERIFICATION.md) section 5) |
| BUG-003 | Low (test) | E2E | Wallet-picker test hard-coded `localhost` in the MetaMask link | FIXED on branch (test only) |
| BUG-004 | Low (test) | E2E | Motion test failed in WebKit dev mode (Strict Mode left sections hidden) | FIXED and deployed (facfec4) |
| BUG-005 to BUG-021 | - | - | Found in the audit of 2026-12-17 and after | `BUG_REGISTER.md` on the branch `stability-validation`. Still open: BUG-019 (market data limit), BUG-020 (late GitHub schedules) |
| BUG-022 | P0, now P1 | Database | Production database out of its monthly allowance, 12-22 to 12-23 | Recovered and fix deployed 2026-12-23; size limited to 0.25 CU 2026-12-24; **compute hours not known** ([DATABASE_SLEEP.md](DATABASE_SLEEP.md)) |
| BUG-023 | P1 | Interface | One late file that cannot be downloaded replaced the whole site with an error page | **FIXED (deployed)** cfd40fb, 2026-12-23 |
| BUG-024 | P3 | Languages | An `/en/...` link opens in the visitor's earlier language while the service worker (`public/sw.js`) is active | **FIXED (deployed)** f81eb8e, 2026-12-24. Reproduced on the live site 2026-12-23; regression test in `tests/e2e/pwa.spec.ts` |
| BUG-025 | P1 | Sign-in | Phantom on a real iPhone connects, then answers the sign-in signature with -32603 | **FIXED (deployed)** f81eb8e, 2026-12-24; one successful sign-in on the owner's iPhone. Android not tested |
| BUG-026 | P2 | Interface | After a page's files fail to download once, "Try again" never recovers | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-027 | P3 | Hosting | Safari sends about 10 security reports per page, half of all requests of an iPhone visit | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-028 | P2 | Monitoring | A Telegram alert is lost when its single attempt meets a network error | **FIXED (live on GitHub)** 97fe699, 2026-12-24 09:43 UTC; no site deploy |
| BUG-029 | P2 | Pages | After a deploy, a returning Chrome visitor can get a page of the release before, without its files | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-030 | P2 | Sign-in | One lost request makes a signed-in person look signed out until the page is loaded again | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-031 | P2 | All live pages | One failed background refresh replaces a working page (a half-filled trade form too) with an error box | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-032 | P2 | Settings, security, copy trading | Some buttons fail without a word; some lists say "none" or load for ever when their data did not arrive | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-033 | P3 | API | Unreadable characters in an address, or two equal first requests at once, answer "server error" (500) | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-034 | P4 | API | Many requests at the same moment can pass a "how many" limit by a few (29 followed wallets instead of 25) | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-035 | P4 | Languages | "Default" and "Wallet" were English in every language on the settings and profile pages | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-036 | P2 | API on Cloudflare | Several requests of a signed-in page at the same moment answer 500 | FIXED and DEPLOYED (`0c4dd2b`, 2026-12-25 00:29 UTC); effect on the live site not yet measured |
| BUG-037 | P2 | Backups | One refused image download could lose the nightly backup | FIXED, on the live branch since 2026-12-25; real run passed |
| BUG-038 | P3 | Phones | Home, OZRN and community pages wider than a 320 px screen | FIXED and DEPLOYED (`0c4dd2b`, 2026-12-25 00:29 UTC), seen on the live site |
| BUG-039 | P2 | Sign-in | Phantom sign-in stops after the connection when the site was opened from the iPhone's home screen | Corrected on `final-stabilization` (`8dd8dbb`): the app is signed in when it is opened again. Closed: live since 2026-12-25 08:22 UTC, confirmed on the owner's iPhone ([OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md)) |
| BUG-040 | P3 | Notifications | A news item reached nobody when an account was deleted at the same moment | Corrected (`0423b38`), live since 2026-12-25 08:22 UTC |
| BUG-041 | P3 | Deploys | A page saved before 2026-12-24 opens once without its files after a deploy (tail of BUG-029) | Cause live since d277ac3; extra safeguard live since 2026-12-25 10:36 UTC ([OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md)) |
| BUG-042 | P2 | Accounts | Removing all wallets in the same instant left an account without any way to sign in | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-043 | P2 | Launchpad | A decision about a project could meet a text that had changed meanwhile | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-044 | P3 | Launchpad | A sale plan saved twice at once became two plans | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-045 | P3 | Admin | Recovery codes used in the same instant | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-046 | P4 | Admin | Two Super Admins could remove each other in the same instant | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-047 | P4 | Pages | The API guide was wider than a small phone | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-048 | P4 | API | Changing something that is deleted in the same instant answered 500 | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-049 | P2 | Wallet, all pages | Signed in through the Phantom app, a phone showed the balance in the portfolio and "Connect wallet" everywhere else | Corrected, live since 2026-12-26 (`fb7fee3`) |
| BUG-050 | P3 | Vaults | The overview counted no vaults while the vault page listed one (member wallet linked later) | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-051 | P3 | Overview | An account with several wallets saw one wallet's balance next to a portfolio that adds them all up, without a word about it | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-052 | P3 | Transactions | Failed or refused transactions showed internal codes such as WALLET_REQUIRED, in English | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-053 | P3 | Trade history, Creator Studio | Amounts of known tokens were shown in base units | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-054 | P3 | Trade orders, all languages | Limit and DCA orders gave no way to cancel when no wallet was connected in the browser; order states, some labels and digits stayed English | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-055 | P2 | Launchpad sale (Devnet) | When the contribution could not be read, the page looked as if the visitor had not taken part, without claim or refund | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-056 | P3 | Launchpad, list of sales (Devnet) | The list of sales made one network call plus six per sale. With nine sales that is 55, above the 50 calls a Worker on the Free plan may make in one request: the last two sales had no grade, and an unreadable vault counted as an empty one | Corrected, live since 2026-12-26 (`6c57a80`) |
| BUG-058 | P1 | Vaults (Devnet; the same code would serve Mainnet) | A transfer accepted a recipient that is not a wallet: the token's own address, a program, a token account, the multisig account. What is sent there cannot be moved again | Corrected, live since 2026-12-26 (`6c57a80`) |
| BUG-059 | P3 | Wallet menu, copy buttons | "Copy address" reported success even when the browser refused, and then showed the button's own text instead of "Copied" | Corrected, live since 2026-12-26 (`6c57a80`) |
| BUG-057 | P3 | Site header, 640 to 1440 px | The button that opens the app stood partly outside the screen; then X and Telegram were missing between 1024 and 1279 px | Corrected, live since 2026-12-26 (`cb47b7b`) |
| BUG-060 | P3 | Persian and Arabic pages, phone tab bar | `$OZRN` read as `OZRN$`; some figures in Latin digits; text showed through the bottom bar | Corrected, live since 2026-12-26 (`cb47b7b`) |
| BUG-061 | P2 | API on Cloudflare | After one stopped request, every later request to the same route on that Worker instance answers 500; on `/api/auth/session` a signed-in visitor looks signed out | Corrected, live since 2026-12-26 (`578e6b9`); effect on the live site not yet measured |
| BUG-062 | P3 | Token Creator, look-alike check | When the outside token search fails, `/api/tokens/similar` answers with an empty list, so the creator sees no warning and no notice that the check did not run. Seen as a failed test (`trust-ui.spec.ts:44`) twice in the Safari run 52008217358 on the live code and once locally on 2026-12-26; 3 local repeats and both browsers of run 52012964466 passed. That the search failed at those moments is inferred from the code, not logged | Corrected, released with `4039c33` (2026-12-26): the answer says that the check is incomplete and the page shows it |
| BUG-063 | P1 | Sign-in, wallet | After signing in with another Google account in the same browser, the wallet of the account before it was connected by itself. Signing out did not let go of the wallet. No access to funds or to the other account followed from it (every signature is still approved in the wallet), but one account acted with another's wallet | Corrected, released with `4039c33` |
| BUG-064 | P2 | Drafts and settings kept in the browser | Token draft, launch wizard, unfinished token creations, copy-bot settings and paper book belonged to the browser, not the account: the next account saw them, and could drop the first one's quick recovery of an unfinished creation | Corrected, released with `4039c33` |
| BUG-065 | P2 | Connect wallet window | A new or locked wallet that never answers locked every button until a reload; a wallet installed while the page was open was not found and nothing said so; Bitget had no "open" link on phones; MetaMask and OKX links differed from their present documents | Corrected, released with `4039c33`; not tried with the real apps |
| BUG-066 | P2 | Changing the wallet on an open page | The copy bot kept orders prepared for the wallet before; the automation panel could for a moment offer a deposit into the earlier wallet's bot; curve position, pool share and consents of the earlier wallet stayed | Corrected, released with `4039c33`; found by reading, never reported |
| BUG-067 | P1 | Every amount field | On a keyboard with a comma as the decimal sign "0,5" became 05 = 5, and in some fields "0,1" was read as 1; Persian and Arabic digits were dropped. The amount shown and the wallet's own question were the only protection. No case of a wrong payment is known | Corrected, released with `454bab3` (2026-12-26 23:27 UTC) |
| BUG-068 | P2 | Every transaction | A lost answer while waiting for the confirmation was shown as a failed transaction, although it was already sent; this invites a second one | Corrected, released with `454bab3` (2026-12-26 23:27 UTC) |
| BUG-069 | P2 | Browsers with blocked or full storage | Pages failed; the copy bot could show a sent order as failed and forget the amount spent today | Corrected, released with `454bab3` (2026-12-26 23:27 UTC) |
| BUG-070 | P2 | Token Creator | "Try again" after an unclear end made a second token instead of asking about the first | Corrected, released with `454bab3` (2026-12-26 23:27 UTC); no test of its own, it needs a signed-in account |
| BUG-071 | P2 | Trading panels | Late answers for another pair, token or amount could set the price or the preview; a pool swap or Devnet copy could be sent with a lower minimum than shown; two copy orders approved together could pass the day's limit; an unread chain looked like "no bot"; favourites that could not be read looked empty | Corrected, released with `454bab3` (2026-12-26 23:27 UTC); found by reading, only partly tested |
| BUG-072 | P1 | Token locks, launch form | After one token was replaced by another in the form, the decimals of the first stayed until the second was read, and for good if that read failed: a lock could be made for a thousandth or a thousand times the amount typed, and a lock cannot be undone. An empty number of days was read as 0. No case of a wrong lock is known | Corrected, released with `e1c04f6` (2026-12-27 01:18 UTC); the lock form itself needs a connected wallet and was not tried |
| BUG-073 | P2 | Launch form, sale pages | A network that did not answer was shown as "no token mint found"; unknown decimals were taken as 0, so amounts were shown in base units | Corrected, released with `e1c04f6` (2026-12-27 01:18 UTC) |
| BUG-074 | P2 | Price alerts, limit orders | Prices under 0.000001 were written as `1.2e-7`; the field drops the letter and reads 1.27. The text of an alert could name another price | Corrected, released with `e1c04f6` (2026-12-27 01:18 UTC) |
| BUG-075 | P2 | Watchlists, favourites | A list of more than 100 tokens showed an error instead of prices; favourites without market data disappeared without a word | Corrected, released with `e1c04f6` (2026-12-27 01:18 UTC); needs a signed-in account, not tried |
| BUG-076 | P3 | Wallet activity, charts | Older activity that did not load showed nothing, and the button did nothing; an interval that failed left the candles of the one before under its name | Corrected, released with `e1c04f6` (2026-12-27 01:18 UTC) |
| BUG-077 | P2 | Scanners | A link or the search to an address on the other network was shown with the data of the network used before | Corrected, released with `e1c04f6` (2026-12-27 01:18 UTC) |
| BUG-078 | P2 | Sign-out | An answer about the session that was asked for before a sign-out could show the person as signed in again on that page (the server's session was closed) | Corrected, released with `e1c04f6` (2026-12-27 01:18 UTC); needs a signed-in account, not tried |
| BUG-079 | P2 | Trading vault and small ones | "Withdraw all" took out at most four tokens and said done; an unsaved tick was undone by a refresh; the balance on the wallet button stayed from the wallet or network before; blocked storage stopped the Phantom return page; a market CSV could hold a formula | Corrected, released with `e1c04f6` (2026-12-27 01:18 UTC); the vault needs a connected wallet and was not tried |
| BUG-080 | P1 | Vaults | A vault proposal was described by the note a member had saved, not by the transfer the blockchain holds, so a member could be shown one recipient and sign another | Corrected, released with `0713ecd` (2026-12-27 05:42 UTC); the real Squads program was used in the test, a real wallet was not |
| BUG-081 | P2 | Accounts | A suspended account's API keys, webhooks, alerts and copy jobs went on; a restricted administrator kept the administrative powers | Corrected, released with `0713ecd` (2026-12-27 05:42 UTC) |
| BUG-082 | P3 | Sign-in | A new sign-in in the same browser left the earlier session open | Corrected, released with `0713ecd` (2026-12-27 05:42 UTC) |
| BUG-083 | P2 | Requests | Bodies without a declared size, changing IPv6 addresses, repeated account changes, failed sign-ins, browser error reports and pictures were not bounded well enough | Corrected, released with `0713ecd` (2026-12-27 05:42 UTC); limits checked on a local Worker, body size on the live site |
| BUG-084 | P3 | Sign-in | Two wallet sign-ins at the same moment could leave an empty account behind | Corrected, released with `0713ecd` (2026-12-27 05:42 UTC) |
| BUG-085 | P3 | Launchpad | Public listings carried the moderators' note to the owner | Corrected, released with `0713ecd` (2026-12-27 05:42 UTC) |
| BUG-086 | P2 | Fees | For a new token and a launch curve the browser did not check the fee's amount and recipient itself, as the swap already did | Corrected, released with `0713ecd` (2026-12-27 05:42 UTC) |
| BUG-087 | P3 | Figures | In Persian and Arabic a short amount such as "26 million $" was shown in the wrong order in tables, and a plus sign stood on the wrong side | Corrected, released with `d6860a4` (2026-12-27 06:22 UTC) |
| BUG-088 | P3 | Settings | A guest saw an almost empty settings page instead of the sign-in card | Corrected, released with `d6860a4` (2026-12-27 06:22 UTC) |
| BUG-089 | P4 | Layout | Card titles squeezed to one word a line on a phone, the fees table hard to read on a phone, information shown like a warning, the motto's full stops misplaced on the sign-in page in right-to-left languages | Corrected, released with `d6860a4` (2026-12-27 06:22 UTC) |
| BUG-090 | P1 | Phantom | Phantom's own browser shows "This dApp could be malicious" and "Request blocked", most likely at the approval of a Devnet purchase | **Open.** The site now says before every approval on Devnet that Phantom needs Testnet Mode, released with `a342eea` (2026-12-27 09:32 UTC). Cause still not proven on the iPhone: no purchase from it has been seen yet |
| BUG-091 | P2 | Trade | A trade paid by a wallet that is not linked to the signed-in account was missing in the history, and the page said nothing | Corrected, released with `a342eea` (2026-12-27 09:32 UTC). Not tried signed in |
| BUG-092 | P2 | Market data | One refusal of the pool list took the chart and the trades away (502) | Corrected, released with `a342eea` and `035d47b` (2026-12-27 09:45 UTC). Seen working on the live site while the provider refused |
| BUG-093 | P2 | All forms | A submit button that was off gave no reason, so it looked broken | Corrected, released with `cec1d41` (2026-12-27 10:37 UTC). Guest parts tried in a browser, signed-in parts read in the code only |
| BUG-094 | P2 | Support | An answer in a ticket needed five characters, so a short answer could not be sent | Corrected, released with `cec1d41` (2026-12-27 10:37 UTC). Not tried signed in |
| BUG-095 | P3 | Lock page, admin errors | A token that does not exist, or a chain that did not answer, left the lock form silent; an error row without details looked clickable | Corrected, released with `cec1d41` (2026-12-27 10:37 UTC). Not tried signed in |
| BUG-096 | P3 | Portfolio risk, copy trading | Both could make more than the 50 outside calls a Worker on the Free plan may make in one request (up to about 120 and 160). What came after the 50th was missing without a word | Corrected, released with `faf1645` (2026-12-27 10:58 UTC). Proven by tests with a refused 51st call; not tried signed in |
| BUG-097 | P4 | Security reports of browsers | Two reports were refused with 400 at 10:12 and 10:13 UTC on 2026-12-27; and every visit logged the site's own service worker as a finding | Limit raised from 16 to 64 KB and the own service worker left out, released with `faf1645` (2026-12-27 10:58 UTC). That the size was the cause is likely, not proven |
| BUG-098 | P2 | 17 buttons that ask "are you sure?" (delete, revoke, cancel a sale, sell now, suspend and others) | They used the browser's own question. The browser inside a wallet app may answer "no" without showing it: the button then does nothing | Corrected: the site's own dialog. Seen working in Chromium at phone and desktop size on a temporary page; not tried in a wallet app |
| BUG-099 | P3 | Edit launch | With an emptied date the Save button did nothing and said nothing | Corrected, not tried signed in |
| BUG-100 | **P1** | Token page, "mint more" | The mint was confirmed, then adding it to the history failed: the form stayed open with an error, and a second click minted the same amount again | Corrected, `token-actions.test.ts`; not tried signed in |
| BUG-101 | **P1** | Launchpad, create a sale | The sale was on the chain, then showing it on the project failed: a second click made a second sale and locked the tokens a second time | Corrected: the sale is remembered in this browser and only "show it on this project" is offered. Not tried signed in |
| BUG-102 | P3 | Launchpad, create a sale | Letters in a number field passed the check and would have reached the chain as 0 | Corrected, `launchpad-program.test.ts` |
| BUG-103 | P2 | Copy automation | Turning it on again after a pause replaced the saved limit per trade by the value of a field that is not on the screen | Corrected, not tried signed in |
| BUG-104 | P3 | 20 smaller faults in forms and buttons | See below | Corrected; most are not tried signed in |
| BUG-105 | **P1** | Swap, curve trade, token lock, vault proposal, deposits, new vault, limit and recurring orders | A signed transaction that was not confirmed in time left the form ready for the same thing again; it can still arrive, so a second click could do it twice | Corrected, `outcome-unknown.test.ts` for the rule; the forms not tried signed in |
| BUG-106 | P2 | All copy buttons | Where the browser refuses the clipboard, as some browsers inside wallet apps do, nothing was copied | Corrected, `copy-fallback.spec.ts`, seen on the live site with a refusing clipboard; not tried in a wallet app |
| BUG-107 | P3 | Simulator reports, market CSV | Browsers inside wallet apps on an iPhone may ignore a download; the file's address was taken away at once after the click | Share sheet on Apple phones; tried in Chromium with a made-up iPhone only |
| BUG-108 | P3 | Smaller faults of buttons and errors | See below | Corrected; most are not tried signed in |
| BUG-109 | P3 | Session | Each use moved the end of a session 30 days on, so a copied cookie that was kept in use never ended; the owner's browser drops its own after 30 days | Corrected, `sign-in-hardening.test.ts`; not tried signed in |
| BUG-110 | P3 | Linking a wallet or Google | The request was not kept for the account that made it: after a change of account in between, the wallet or Google account was linked to the other one | Corrected, `sign-in-hardening.test.ts`; not tried signed in |
| BUG-111 | P2 | Google sign-in | An address that a company or school gives to another person opened the account of the person who had it before, although that account already had its own Google identity | Corrected, `sign-in-hardening.test.ts`; not tried signed in |
| BUG-112 | P3 | Settings, "Link Google" | A refusal, for example a Google account of another OZRAN account, was not shown: the button seemed to do nothing | Corrected, `link-google-answer.spec.ts` |
| BUG-113 | P3 | Administration, second factor | The code could not be given with Persian or Arabic digits, or as "123 456": the button stayed off | Corrected, `admin-lists.test.ts`; tried in Chromium on a test page |
| BUG-114 | P3 | Administration, announcements | Publishing or taking down one announcement emptied the form with another, half written one; "Edit" filled a form out of sight | Corrected; tried in Chromium on a test page, no lasting test |
| BUG-115 | P3 | Administration, all lists with pages | After the last entry of the last page was dealt with, the list said "nothing here" without a way back | Corrected, `admin-lists.test.ts` |
| BUG-116 | P3 | New vault | With a threshold of 2 and one member taken away, the list had the entry 1 only while 2 was kept: the button stayed off and nothing could be chosen | Corrected; tried in Chromium on a test page, no lasting test |
| BUG-117 | P2 | Limit orders and recurring buys, Mainnet | Before the wallet signs, only the amount paid was compared with the form. A wrong price, token to receive, end, interval or fee in the order would not have been noticed | Corrected, `inspect-tx.test.ts` with real instructions; real unsigned Mainnet orders accepted, a wrong price refused |
| BUG-118 | P3 | Swap, slippage | The percentage of one's own could not be emptied and took no Persian or Arabic digits | Corrected, `number-input.test.ts`; tried in Chromium |
| BUG-119 | P3 | Swap, Mainnet | When the price moved further than the slippage allows, the text spoke of a refused trial run and the amounts | Corrected, `tx-text.test.ts` |
| BUG-120 | P3 | Orders and quotes, Mainnet | Refusals of Jupiter, such as the smallest order of 5 dollars, were shown in English in every language; a recurring buy of a Token-2022 token failed without a reason | Corrected, `api-error-localizer.test.ts`, `tx-text.test.ts` |
| BUG-121 | P3 | New token and new vault, Mainnet | These transactions had no priority fee, and a wallet cannot add one because a second key signs first: on a busy network they can expire | Corrected, `token-builder.svm.test.ts`, `squads.svm.test.ts`; not sent on Mainnet |
| BUG-122 | P2 | Reading Mainnet transactions | Transactions of version 1, common on Mainnet now, could not be read in three places: movements of the official wallets, the creator in a trust check, curve events | Corrected, `tx-versions.test.ts` |
| BUG-123 | P3 | Portfolio, Mainnet | When only the names of the tokens did not arrive, the prices and the total were hidden too | Corrected, `scan-wallet.test.ts` |
| BUG-124 | P1 | Copying a trade, Mainnet | The window showed no price impact and asked for no agreement, unlike the swap form: a copy into a thin market could lose a large part of the money | Corrected; tried on a temporary page |
| BUG-125 | P2 | Copying a trade, Mainnet | A copy that could not be written to the history was missing from it without a word | Corrected |
| BUG-126 | P2 | Limit orders, Mainnet | A price far below the market, for example a missing zero, had only a small warning | Corrected, `limit-price.spec.ts` |
| BUG-127 | P1 | Limit orders, Mainnet | The market price of a cheap token was rounded to one digit. For BONK in USDC it was 49 % too low, and the "Market" button offered that price | Corrected, `reference-price.test.ts`, `limit-price.spec.ts` |
| BUG-128 | P3 | Vaults | Carrying out a proposal too large for one transaction answered "server error" | Corrected, `vault-too-large.test.ts` |
| BUG-129 | P3 | Languages | Common refusals while trading or using a vault (balance too small, not a member, may not vote) were English for everybody | Corrected, `refusals.test.ts` |
| BUG-130 | P2 | Tokens | The name and picture of a token were unreadable for wallets whenever the database was down | Corrected, `token-file-copy.test.ts` |
| BUG-131 | P2 | Token Creator | After the page was closed behind a signature, the form was still filled and "Create" could make and charge a second token | Corrected, `pending-creations.test.ts` |
| BUG-132 | P3 | Token Hub | With an address set, the page would still say that no token exists, and name pump.fun as its place whenever that could not be read | Corrected, `ozrn-mint-tools.test.ts` |
| BUG-133 | P2 | Launchpad | With the site on Mainnet, a sale that runs on Devnet was read and signed on Mainnet: a contribution and its refund looked missing | Corrected, `default-network.test.ts` |
| BUG-134 | P2 | Trading | A refused or used-up Jupiter key would have closed every swap, order and price | Corrected before the key was used, `market-http-retry.test.ts` |
| BUG-135 | P2 | Trading | Every step of a swap asked for a new quote: figures changed under an open review and the accepted price impact was reset; with the review switched off, an unverified token was bought without its warning | Corrected, checked in a guest browser with a made-up wallet |
| BUG-136 | P2 | Network | The browser's reads had no second endpoint, the server's own had: with the RPC provider down or over its quota, balances, checks before signing and confirmations would all have stopped | Corrected, `rpc-proxy-backup.test.ts` |
| BUG-137 | P2 | Trading | Orders after the tenth could not be seen or cancelled, orders showed addresses instead of names, and the market price beside a new limit order was never read again | Corrected, `order-names.test.ts`, `limit-price.spec.ts` |
| BUG-138 | P2 | Vaults | A vault whose page was closed after the signature was paid for but missing from the list, with its address nowhere to be found | Corrected, `pending-vaults.test.ts` |
| BUG-139 | P3 | Copy trading | After "the price moved" every further try failed with the old quote; a balance read late replaced the amount typed; a trade in a thin pool had no yes of its own | Corrected, checked in a guest browser with a made-up wallet |
| BUG-140 | P3 | Portfolio | With the price service down, or a price known to one wallet only, the total said $0 or too little instead of "not known" | Corrected, `portfolio-value.test.ts` |
| BUG-141 | P2 | Availability | A program looking for forgotten secrets (`/.env` and the like) made the app run for each address and used up the CPU limit: 210 of about 250 requests in 15 seconds were stopped | Corrected, live since 2026-12-28 05:19 UTC (`a85a472`), `probe-paths.test.ts` |
| BUG-142 | P2 | Appearance | Persian and Arabic text was shown in Arial on every device that has Arial, never in the font chosen for it | Corrected, live since 2026-12-28 05:19 UTC (`a85a472`), `arabic-script-font.test.ts`, `arabic-script-font.spec.ts` |
| BUG-143 | P2 | Wallet | An iPad was taken for a Mac and offered browser extensions instead of the wallet apps | Corrected, live since 2026-12-28 05:19 UTC (`a85a472`), `wallets.spec.ts` (iPad) |
| BUG-144 | P1 | Token Creator, pools | On Mainnet an action could stop with "BlockhashNotFound" before the wallet opened | Corrected, live since 2026-12-28 07:57 UTC (`8e9a8e2`), `mainnet-signing.test.ts` |
| BUG-145 | P2 | Network access | A signed transaction could be refused by a node that is a moment behind, and was not passed on again | Corrected, live since 2026-12-28 07:57 UTC (`8e9a8e2`), `mainnet-signing.test.ts` |
| BUG-146 | P2 | Token management, pools | Changes to a token, pools and pool swaps carried no priority fee on Mainnet | Corrected, live since 2026-12-28 07:57 UTC (`8e9a8e2`), `mainnet-signing.test.ts` |
| BUG-147 | P3 | Pools | The review of a new pool left out about 0.0156 SOL of account deposits, showed no total, and no pool fee at all when that could not be read | Corrected, live since 2026-12-28 07:57 UTC (`8e9a8e2`), `mainnet-signing.test.ts` |
| BUG-148 | P3 | Database, scheduled jobs | On 2026-12-28 the database took more than 15 seconds to wake at ten full hours; the jobs of those minutes failed, and the answer was 500 instead of the clear 503 | The answer is corrected on `final-stabilization`, **not released**; the slow waking itself is watched, `db-unavailable.test.ts` |
| BUG-149 | P2 | Telegram scan bot | In a group the bot received the messages but did not scan | Released 2026-12-29 20:59 UTC (`0af0df5`), `scan-bot.test.ts`; confirmed in a real group at 21:01 UTC |
| BUG-150 | P2 | Token scanner, Trust Score | An extension that does nothing today was reported as in use; a failed metadata request was reported as "no metadata" | Released 2026-12-29 21:34 UTC (`eddb895`), `extension-use.test.ts`; seen right on the live scanner for PYUSD |
| BUG-151 | P2 | Roadmap, search engines | The list of releases linked to 14 commits that the public history no longer has; `/faq`, `/contact` and `/status` carried the description of the home page; every page claimed in the sitemap to have changed at the last deployment | Released 2026-12-29 23:37 UTC (`860b982`) |
| BUG-152 | P3 | Launch simulator | An emptied field for buyers, fee or vesting showed the name of a missing text instead of "Enter a number" | Released 2026-12-29 23:37 UTC (`860b982`) |
| BUG-153 | P3 | Accessibility, narrow phones | `/auth` had no main part, the network notice belonged to no part, two tables had a column without a name, the trust table could not be scrolled by keyboard; the Russian token form was 2 px wider than a 320 px screen | Released 2026-12-29 23:37 UTC (`860b982`) |
| BUG-154 | P3 | Titles, search | The 404 page, notifications, profile, token management and market token pages had the general title; a token search with signs such as `<` ended with "HTTP 403"; `/favicon.ico` was missing | Released 2026-12-29 23:37 UTC (`860b982`) |
| BUG-155 | P2 | Token and wallet scanner, home page | In Persian and Arabic the search icon lay on the first characters of the pasted address | Released 2026-12-29 23:37 UTC (`860b982`) |
| BUG-156 | P3 | Languages | A visitor who had seen the site in one language and then opened a link in another (a Persian page from a search, for example) got the old language again at the next plain address, while the service worker is active | Released 2026-12-30 08:20 UTC (`47d9b7a`); found by the Safari run |
| BUG-157 | P2 | Vaults | "New vault" on the overview opened the page of a vault called "new", which ends in an error for a signed-in person | Released 2026-12-30 17:12 UTC (`87a9161`) |
| BUG-158 | P3 | Overview, market, transparency, security, status | The page jumped while it loaded (overview on a phone: a layout shift of 0.31 to 0.42; up to 0.1 is good) | Released 2026-12-30 17:12 UTC (`87a9161`); the network banner 17:35 UTC (`34079b3`) |
| BUG-159 | P3 | Accessibility | Eight pages skipped a heading level; the programs table of `/security` could not be scrolled with a keyboard on a phone | Released 2026-12-30 17:12 UTC (`87a9161`) |
| BUG-160 | P2 | Market list | Going back from a token lost the page number, search and filters, and on a phone the place in the list | Released 2026-12-30 17:12 UTC (`87a9161`) |
| BUG-161 | P4 | Administrator roles | Two requests that both found a role missing on an empty database: the second failed. It stopped the deployment of `a10eb9b` at its tests | Released 2026-12-30 17:12 UTC (`87a9161`); test `ensure-role.db.test.ts` |
| TEST-5 | P3 | Unit and database tests | 1 failure in 10 full runs on 2026-12-26; the name of the test was not kept, and it did not come back | Open, watched |

## BUG-001 — server-side RPC broken on Workers (regression from ae21aa0)
- **Found:** Phase A, 2026-12-16 ~22:00 UTC. Live `/api/status` reported `rpcDevnet: down` and `rpcMainnet: down`
  ("Solana RPC is unreachable") while the browser RPC proxy `/api/rpc/devnet` answered normally.
- **Reproduce:** `curl https://ozran.nova-eb45ca.workers.dev/api/status` → `rpcDevnet.state = "down"`.
- **Root cause:** `src/lib/server/rpc.ts` (commit ae21aa0, 2026-12-16 17:06 UTC) passed `redirect: "error"` to `fetch`.
  Node (unit/e2e tests) accepts it; the Cloudflare Workers runtime throws `TypeError: Invalid redirect value. Use "follow"
  or "manual". To use "error", enable the fetch_redirect_error compatibility flag.` Reproduced locally in workerd
  (wrangler 4, compatibility date 2026-11-01, the project's flags).
- **Impact (since ~17:13 UTC deploy):** the 24 server modules that call `rpc()` — token creation verification, trade
  recording, scanners, Trust Score, curve pages, vaults, copy trading signals/executors, monitoring, admin revenue and
  reconciliation, project submission checks. No funds at risk (the server never signs user transactions; failed
  verification refuses to record), but these features do not work on the live site.
- **Fix:** `redirect: "manual"`; any 3xx is treated as an outage and the next endpoint is tried (a redirect is still
  never followed).
- **Regression tests:** `tests/unit/rpc-failover.test.ts` (fetch that rejects `"error"` like Workers; 3xx fails over
  without following) and `tests/unit/workers-compat.test.ts` (no `redirect: "error"` anywhere in `src/` or `worker.ts`).
  All three fail on the old code and pass on the fix.
- **Deployed and verified (2026-12-16 ~22:30 UTC):** owner approved; commit 1f0e296 deployed (run 49919936771). The new
  post-deploy smoke test passed on attempt 1 (live build `1f0e2968ff5a`, database and Devnet RPC operational). Live
  `/api/status` 3×: `rpcDevnet` and `rpcMainnet` operational. A real server-RPC feature, the live token scanner, returned
  the Devnet Token-2022 mint `4fh5QvMj…` with supply 1000000500, mint/freeze authority null, immutable metadata and
  creation signature `2evFuFeb…` — matching the chain.
- **Prevention:** deploy workflow now runs a post-deploy smoke test against the live Worker (build id, database and
  Devnet RPC state from `/api/status`). Takes effect once merged.

## BUG-002 — Cloudflare Workers CPU limit (error 1102)
- **Found:** Phase G, 2026-12-16 ~22:05 UTC.
- **Reproduce:** request any endpoint at ~1 request / 2–4 s, e.g. `/api/health`; a share of responses are HTTP 503 with
  body "Error code: 1102".
- **Evidence:** read-only `wrangler tail` via the diagnostics workflow (run 49918091574, aggregates only):
  50 events → `fetch:ok` 40, `fetch:exceededCpu` 7, `cron:ok` 3; exception `Error: Worker exceeded CPU time limit.` ×9.
  Affected routes included `/api/health`, `/api/status`, `/fa`, `/fa/roadmap` — i.e. not one heavy endpoint.
  Own sampling: 10 of 45 (22%), 10 of 50 (20%); during a burst of authenticated API tests most requests needed retries.
- **Root cause (measured):** the Workers Free plan allows 10 ms CPU per request. `src/lib/server/db.ts` built a new
  `PrismaClient` for every request on Workers (a socket may not cross requests). Building one runs Prisma's query
  compiler over the whole schema: measured on Node, constructor 27 ms + connect 9 ms + first query 18 ms of CPU, versus
  1–2 ms for a query on an existing client. Every database route paid this on every request. Prerendered pages were
  checked and are already served from the static-assets cache in production (`x-opennext-cache: HIT` on live `/fa/roadmap`).
- **Fix (branch `live-qa`, not deployed):** one `PrismaClient` per Worker instance over a request-scoped driver
  adapter (`src/lib/server/db-adapter.ts`): each request still gets its own connection (opened on its first query,
  reused by its later queries and transactions); only the compiled client is shared. Node is unchanged.
- **Measured in workerd** (local `wrangler dev`, production build, CPU time of the workerd processes, 50 sequential
  requests per route; each figure includes ~11 ms of local proxy/harness overhead, see `/api/health` which has no DB):

  | Route | Before | After |
  |---|---|---|
  | `/api/health` (no DB) | 14.0 ms | 11.4 ms |
  | `/api/health?ready=1` | 74.4 ms | 17.2 ms |
  | `/api/projects` | 100.0 ms | 17.4 ms |
  | `/api/governance` | 89.6 ms | 16.4 ms |
  | `/fa`, `/fa/roadmap` (cached pages) | 21.2 / 18.2 ms | 16.6 / 16.0 ms |

  Local CPU is not Cloudflare's CPU, so whether every request now fits in 10 ms on the Free plan is **not verified** until
  deployed and re-sampled.
- **Checks on the fix:** unit `tests/unit/db-adapter.test.ts` (one connection per request, reused; new request → new
  connection; failed connect retried; dispose leaves request connections alone); real-database
  `tests/integration/db-adapter.db.test.ts` (one client, one connection per request, interactive transaction commit and
  rollback). In workerd with the fix: 30 concurrent `/api/health?ready=1` all 200; SIWS sign-in/out flow 15/16 (the one
  failure is the local URI vs configured APP_URL, a local artifact); Phase G security script 23/23; no
  "cross-request I/O" errors in the workerd log. Full vitest: 115 files, 632 passed, 1 skipped; tsc and eslint clean.
- **Known limit:** Prisma batches `findUnique` calls made in the same tick on one client. Two requests in the same
  instance could have such calls batched onto the first request's connection; both wait for the same result, so the
  connection outlives the batch. Not observed in testing.
- **Options if still over the limit after deploy:** Workers Paid plan (USD 5/month) — owner decision.
- **Impact:** intermittent 503s on any page or API call, including sign-in and writes. Users see Cloudflare's error page.

## BUG-025 — sign-in with the Phantom app fails on a real iPhone
- **Found:** 2026-12-24 03:35 UTC, by the owner on iPhone Safari, two attempts. Earlier phone tests used a simulated Phantom
  that signed anything, so they passed.
- **Evidence:** production logs
  ([run 51502591500](https://github.com/shahrozrzm/OZRAN/actions/runs/51502591500)): both times Phantom accepted the
  connection, the server created the challenge (200), and Phantom answered `signMessage` with
  `errorCode=-32603 "Unexpected error"` after 3 to 5 seconds. The page then offered only "Start again".
- **Cause: very likely the Devnet request** (see "Confirmed" below); Phantom's own reason is not visible. Phantom documents -32603 as a failure inside Phantom and gives no detail. Two things in our
  request are suspects: the connection asked for `cluster=devnet`, and the message is a Sign-In-With-Solana text sent as a
  plain message. No Phantom app can run in the test environment.
- **Change:**
  1. The connection asks for Phantom's default cluster. Signing in belongs to no network. No transaction uses this link.
  2. If Phantom still fails, the page says so with the code and offers Phantom's own `signIn` request, then opening OZRAN
     inside Phantom. Other failures except a refusal offer the last one too.
  3. Browser extension and in-app browser: on the same internal error the site tries the wallet's `signIn`. The answer
     counts only if the wallet signed exactly the server's text with the same account.
- **Not changed:** the message, nonce, expiry and server checks. A plainer message was rejected as a fix: with the standard
  text Phantom can warn when another site asks for the signature.
- **Tests:** the simulated Phantom now fails as the real one did. `tests/unit/phantom-signin.test.ts` and four browser
  tests in `tests/e2e/wallets.spec.ts`. The browser tests for BUG-024 and BUG-025 fail on the live version (cfd40fb).
- **Deployed:** 2026-12-24 04:57 UTC with the owner's approval ([run 51512186978](https://github.com/shahrozrzm/OZRAN/actions/runs/51512186978)).
- **Confirmed:** 2026-12-24 05:52 UTC. The owner signed in from the same kind of browser (iPhone Safari). Logs
  ([run 51521485293](https://github.com/shahrozrzm/OZRAN/actions/runs/51521485293)): connect, challenge 200, signature without an error code, verify 200. The first way
  worked, so the message text was not the cause. That request changed in two ways: no Devnet, and `app_url` on the signature
  request. Which of the two mattered was not tested separately.
- **Not seen on a real phone:** the fallback buttons (not needed), Android, and other wallets.

## BUG-026 — "Try again" does not recover from a file that failed to download
- **Found:** 2026-12-24, by checking what an open tab does after a release.
- **Reproduce:** open `/en/app`, make files that are not loaded yet answer 404, open Trade: "Something went wrong". Restore
  the files and press "Try again": the same page again. The browser remembers the failed file until a full page load.
- **Who meets it:** a visitor on a weak connection. **Not** the ordinary open tab after a release: the previous and the
  current release were run behind one address and switched while pages were open. Eight menu links loaded the new version by
  themselves, 0 missing files.
- **Fix:** for this kind of error the page loads itself again once (at most once a minute, not offline), and the button does a
  full load. The text says it is a network error. Other errors are unchanged.
- **Tests:** two in `tests/e2e/weak-connection.spec.ts`; both fail on f81eb8e.

## BUG-027 — security reports from Safari use up requests
- **Evidence:** the owner's iPhone visit of 2026-12-24 05:51 UTC: 28 of 54 requests were `/api/csp-report`, 8 of them
  refused by our own limit ([run 51521485293](https://github.com/shahrozrzm/OZRAN/actions/runs/51521485293)). The Free plan
  allows a limited number of requests a day.
- **Cause:** the report-only policy (`CSP_PLAN.md`, option A). Next.js loads its own files in a way that policy reports, and
  Safari sends each report as its own request.
- **Fix:** only Chromium browsers get the report-only header. **The enforced policy is unchanged for everyone**; the
  report-only one never blocked anything.
- **Limit:** a problem that exists only in Safari would no longer be reported by this policy.
- **Tests:** `tests/unit/report-only-header.test.ts`. To confirm after a deploy: an iPhone visit without these requests.

## BUG-028 — a lost alert message
- **Found:** 2026-12-24 09:15 UTC, in a real test of the failure message: "Telegram: failed", while the next message arrived
  ([run 51553291653](https://github.com/shahrozrzm/OZRAN/actions/runs/51553291653)).
- **Cause:** one network error, kind unknown (12 of 12 later attempts connected). The defect is ours: a single attempt, and a
  green run when a recovery message is lost.
- **Fix:** three attempts for network errors and busy servers. A message that is still not delivered fails the run, so the next
  run tells the owner again. The error's name and code are shown, never its text (the address holds the token).
- **Tests:** two in `tests/unit/uptime-check.test.ts` fail on the live version. Real failure and recovery messages were sent with
  the fix ([run 51554392095](https://github.com/shahrozrzm/OZRAN/actions/runs/51554392095)).

## BUG-019 — update 2026-12-24
One real visitor met five 502 answers in three minutes on the live release (market list twice, chart once, trades twice; all
after our own second try). Severity raised from P4 to P2. The cause is still the free services' request limits.

## BUG-029 — a page of an earlier release after a deploy
- **Found:** 2026-12-24 in the live logs: at 08:49 and 09:19 UTC a desktop Chrome asked for 16 and then 20 script, style and font
  files that the live release does not have (404). The live pages themselves name only files that exist (30 of 30 checked).
- **Cause, reproduced in Chromium:** pages were sent with `stale-while-revalidate` for 30 days, which OpenNext adds. The site's
  service worker fetches pages with `fetch()`, and Chrome then answers from its own copy and asks the server only afterwards.
  Without the service worker it does not happen.
- **Effect:** the first page after a deploy can stay without style and buttons. Loading it again helps.
- **Fix:** pages are sent with `max-age=0, must-revalidate`. The browser always asks the server first.
- **Tests:** `tests/unit/page-cache.test.ts`; the headers of the built Worker, run locally; the same Chromium test with the new
  header shows the new page at once.
- **Limit:** copies made by the live release keep the old rule. The deploy that brings the fix can still show the fault once to
  people who visited before.

## BUG-030 — signed in, but the page asks to sign in
- **Found:** 2026-12-24, while looking for the reason why the notification bell's test passed only on its second try in WebKit
  ([run 51525273742](https://github.com/shahrozrzm/OZRAN/actions/runs/51525273742)).
- **Cause:** the page asks the server once who is signed in. Any failure, also a lost connection, counted as "signed out", and
  nothing asked again. The session itself was never lost: loading the page again helped.
- **Fix:** two more tries (after 0.5 and 2 seconds). Only an answer from the server signs the page out; if no answer comes, a
  person who was signed in stays so on screen, and a fresh page asks to sign in. The server still checks every request itself.
- **Tests:** two in `tests/e2e/weak-connection.spec.ts`. The first fails on the code before the fix.
- **The bell's test:** the reason of its one failure is **not proven**. It passed 45 of 45 times when repeated in WebKit
  ([run 51589111407](https://github.com/shahrozrzm/OZRAN/actions/runs/51589111407)), taking up to 36 seconds on the slow
  development server. A lost request (this bug) or that slowness fit the failure. The test now waits up to 40 seconds.

## BUG-031 to BUG-035 — bug hunt over the whole project, 2026-12-24
What was tried: 6,510 broken requests to every API route that does not call a market provider (local server); 56 pages signed
in (English, Arabic) and signed out (French) on the local server, and signed out in Persian on a phone screen (**live site, one page at a time,
only looking**); 46 pages with every data request broken in five ways; two users, one of whom tried 14 ways into the other's
things; simultaneous requests. No page of the live site failed, and no access to another person's data was found.

- **BUG-031.** The shared data loader (`src/lib/client/use-fetch.ts`) reported a failed refresh like a failed first load, and
  most pages then draw only the error. The curve page refreshes every 10 seconds, so one lost request took its trade form
  away. Now the data stays, a refresh the person asked for says that it failed, and the status page, which must not show old
  checks as the present, still turns to the error. The loader also kept the data of the previous network, token or wallet on
  screen until the new data came; now it shows it as loading (`src/lib/client/fetch-scope.ts`).
- **BUG-032.** Ending a session, making a wallet the default, pausing a followed wallet, untracking a wallet and "mark all as
  read" showed nothing when they failed; a setting that was not saved kept its new position. Token locks, curve trades,
  followed wallets, the profile's lists and the bell said "none", and automation, notification and trading settings loaded for
  ever. Each now shows the error, with a button to try again where it is a list.
- **BUG-033.** `%00` in an address reached PostgreSQL, which refuses it; the first "favourites" of a new account collided when
  asked for twice at once; a body of `null` to the automation route. Now 400, success and 400. Two equal new watchlists: one is
  made, the other is told (409). Firefox in GitHub's test run then met the same collision in another
  place: the first two visitors of a token's curve page, one of whom got the 409. A curve, a lock, a trade and the records
  written after a transaction are now written once more instead ([run 51606512283](https://github.com/shahrozrzm/OZRAN/actions/runs/51606512283)).
- **BUG-034.** The limit is counted before the row is written, so simultaneous requests are counted alike. Seen: 29 of 25
  followed wallets, 7 of 5 webhooks, 29 of 20 watchlists. Rate limits bound it. Changed on
  2026-12-25 together with BUG-042, which has the same cause and does harm: these steps now hold a lock on the person's row.
- **Tests:** `tests/e2e/failed-requests.spec.ts`, `tests/unit/fetch-scope.test.ts`,
  `tests/integration/request-refusals.db.test.ts`. On the code before the fixes, four of the five browser tests fail, and so
  does the database test; the fifth (status page) guards what was already right.
- **Not covered:** the wallet apps themselves, real iPhones and Android phones, signed-in use of the live site, and load.

## BUG-036 — simultaneous signed-in requests answer 500
- **Found:** 2026-12-24 on the local Cloudflare Worker, then in the live logs of the same day: `/api/me/summary` 2 of 10 and
  `/api/notifications` 1 of 36 answered 500; one was inside the Phantom app on the owner's iPhone at 10:11 UTC.
- **Reproduce:** the built Worker, 6 simultaneous signed-in requests: 101 of 150 failed on a warm Worker, and all of 10 fresh
  starts. The build of `f81eb8e` does the same: the fault is older than the present release.
- **Cause, proven:** one Prisma client serves every request of a Worker instance. Prisma collects equal reads (`findUnique`, and
  arrays of queries) of one moment in a single queue and sends them together, over the connection of whichever request came
  first. Workers does not let one request wait for another's connection: it reports "your Worker's code had hung".
  A first idea, that requests share the start of the client, was tested and was wrong (35 of 60 still failed).
- **Fix:** one queue per request (`src/lib/server/request-loader.ts`). Reads of one request are still joined.
- **After:** 0 of 150 warm, 0 of 180 on fresh starts; 240 of 240 with 4 users at once, none got another user's data.
- **Tests:** `tests/integration/request-loader.db.test.ts`; 2 of its 4 tests fail on the old code. One test fails if a new Prisma
  version moves the private field this depends on.
- **Not yet known:** the effect on the live site. Deployed `0c4dd2b`, 2026-12-25 00:29 UTC; signed-in visits in the logs will show it.

## BUG-037 — a refused image download could lose a backup
- **Found:** 2026-12-24. The registry refused GitHub's machines with "Data limit exceeded" in browser tests. The backup downloads
  its scratch database the same way, once, from one registry. No backup was lost to it so far.
- **Fix:** two registries, three rounds of tries. **Tests:** `tests/unit/workflow-guards.test.ts`; the script with 0, 3 and 9 refusals;
  real run 51679947747 (68 tables, 778 of 778 rows, decryption checked).

## BUG-038 — pages wider than a small phone
- **Found:** 2026-12-24, 18 pages at six widths. At 320 px, home, OZRN and community were 4 to 39 px too wide in all seven languages.
- **Cause:** a grid without a column limit grows with its longest text. **Fix:** `grid-cols-1` on the two grids.
- **Test:** `tests/e2e/redesign.spec.ts`, 35 pages; names 20 pages on the old build, none on the new one.

## BUG-049 — "Connect wallet" for a visitor whose balance the portfolio shows
- **Found:** 2026-12-26 by the owner, on the live site.
- **Reproduce:** sign in with a wallet that is not connected in this browser (Phantom app from a phone's own browser, or a
  second device), then open the pages. On the code of `3f7084e`, all 37 app pages without an id in their address said "Connect
  Wallet" in the header; the overview, locks and trade pages also said so in their content.
- **Cause:** two sources for "my wallet". The portfolio reads the wallets of the account; the other pages asked only the wallet
  library of the browser. The Phantom app signs the login and returns, so the browser never has a connected wallet.
- **Fix:** one source for reading, `src/components/shell/use-my-wallet.ts`: the wallet connected here, else the account's default
  wallet. Used by the overview, header, home page button, balances, limit and DCA orders, locks, curve positions, sale
  contribution, Devnet trade form, both copy trade bots, vaults and token management. Signing is unchanged: it still needs
  a wallet connected in this browser, and says so where the button is.
- **Same family:** on a phone, "Connect" sent a signed-in visitor through the Phantom sign-in again and back to the same page.
  It now offers to open the page inside the wallet app. A failed balance read showed the raw network error; it now retries, then
  shows a translated message with a retry button.
- **Tests:** `tests/e2e/account-wallet.spec.ts` (10).
- **Not covered:** a real iPhone, and the sale contribution, curve position, order cancel and bot panels with real data: these were read, not run.

## BUG-050 to BUG-055 — pages that disagree with each other or hide a failure
- **Found:** 2026-12-26, by looking for the family of BUG-049: two pages with different answers to the same question.
- **BUG-050:** The overview counted no vaults while the vault page listed one (member wallet linked later). *Evidence:* Integration test: count 0, list 1 on the former code. *Fix:* One query for the count, the list and the notifications, `src/lib/server/vaults.ts`.
- **BUG-051:** An account with several wallets saw one wallet's balance next to a portfolio that adds them all up, without a word about it. *Evidence:* Read in the code, then in the browser. *Fix:* The card says that it shows one of several wallets.
- **BUG-052:** Failed or refused transactions showed internal codes such as WALLET_REQUIRED, in English. *Evidence:* Unit test over every code thrown by the client. *Fix:* One translation place, `src/components/shell/use-tx-text.ts`, 7 languages.
- **BUG-053:** Amounts of known tokens were shown in base units. *Evidence:* Integration test. *Fix:* Symbol and decimals of tokens OZRAN knows are sent with the row.
- **BUG-054:** Limit and DCA orders gave no way to cancel when no wallet was connected in the browser; order states, some labels and digits stayed English. *Evidence:* Crawl of all pages in Persian. *Fix:* A connect button beside the orders; labels and digits follow the language.
- **BUG-055:** When the contribution could not be read, the page looked as if the visitor had not taken part, without claim or refund. *Evidence:* Browser test with a failing network. *Fix:* Bounded retries, then a message with a retry button; the same retries for the curve position and lock pages.
- **Tests:** `tests/e2e/consistency.spec.ts` (7), `tests/unit/tx-text.test.ts`, `tests/integration/vault-wallets.db.test.ts`,
  `tests/integration/tx-center-creator.db.test.ts`.
- **Checks of the same code:** types, lint, 7 languages, 1050 unit and database tests (1 skipped), 415 browser tests in Chromium.
  Browser matrix run 51910059463 on `009e8bc`: Safari engine 403 passed, 12 skipped; Firefox 370 passed, 6 skipped, 1 passed on the
  second try (`account-wallet.spec.ts`, opening `/app/launchpad/curves` ended with the browser's "unknown error"; cause not proven).
- **Not covered:** a real phone; a sale, orders and vaults with real chain data (the browser tests use prepared answers); reasons
  that the network gives in English inside a refused transaction are shown as they come.

## BUG-056 — the last sales of the list without a grade
- **Found:** 2026-12-26, in the check after the deploy of `3a5a012`: `/api/health?ready=1` showed 12 and 8 failed Devnet calls while
  Devnet itself was healthy. Older than that release: the code dates from the Integrity Passport.
- **Cause:** see the table. The exact text of the refusal was not seen in the logs; the count (55 against 50), the two sales at the
  end of the list and the test below agree with it.
- **Fix:** all sales with one call, mints and vaults of the listed sales with one, contributions with one per listed sale: 14 at
  most, however many sales there are. A read that fails is an error, not an empty vault. The unlock tracker read one sale per call
  (up to 50) and now reads 100 per call.
- **Tests:** `tests/unit/sales-list.test.ts` (5; three fail on the former code) refuses every call after the 50th. Real Devnet, local
  build: all nine sales graded, the seven that had a grade kept it.
- **Same limit, not yet measured:** portfolio risk (up to 12 tokens) and copy signals (up to 10 wallets) may need more than 50
  calls for one request on Mainnet. Both catch the failure and show less, without saying so.

## BUG-058 and BUG-059 — sending to a wrong address
- **Found:** 2026-12-26, walking through deposit and withdrawal on a phone screen. No case with a user is known; vaults are open on
  Devnet only. BUG-057 is described below.
- **BUG-058, cause:** only the form of the address was checked, in the browser and on the server. The program accepts any address.
- **Fix:** the server looks the recipient up and refuses programs, accounts of the two token programs and Squads multisig
  accounts (`badRecipient` in `src/lib/solana/squads.ts`); if the lookup fails, no transaction is built. The form refuses the
  vault itself, its multisig and the vault's tokens at once. One text in 7 languages.
- **Not covered:** an account of any other program is accepted, because program-owned wallets (other vaults) are valid
  recipients. A new, wrongly typed wallet address cannot be recognised.
- **BUG-059, fix:** one copy function that reports failure; the wallet menu shows the whole address, so it can be copied by hand.
- **Tests:** `tests/unit/vault-recipient.test.ts`, two in `tests/e2e/account-wallet.spec.ts`.

## BUG-057 and BUG-060 — tidy header, Persian and Arabic text

- **BUG-057, found** in pictures on 2026-12-26. Outside the screen: English 163 px at 768; Russian 316 px at 768 and 163 at 1280;
  Spanish 69 at 1280. With the install button also English 23 px at 1024 and French 6 at 1280.
- **Fix:** the links replace the menu button by the length of the language's words. A first form dropped X and Telegram from the
  bar between 1024 and 1279 px; Safari's engine showed it. Now they stay, and the community page's link comes in at 1280 px.
- **Test:** `redesign.spec.ts` measures nine widths in seven languages, with and without the install button, and asks for a way
  to X and Telegram at each. It fails on the former builds.
- **BUG-060, cause:** a "$" before Latin letters takes the direction of the text around it; some figures were not formatted for the
  language; on phones the bar was 95 % opaque.
- **Fix:** the ticker is isolated in the messages and in project cards, figures use the language's digits, the bar is solid.
- **Test:** `redesign.spec.ts` measures where the "$" is drawn on three pages, the digits of the market summary and the bar's colour.

## BUG-061 — one stopped request breaks the ones after it

- **Found:** 2026-12-26, 20:00:48 to 20:01:02 UTC, by our own check of the live site: 87 page loads in under a minute. Cloudflare
  stopped 8 requests (error 1102), then `/api/auth/session` answered 500 ten times. At 20:01:32 it answered 200 again. No case
  with a visitor is known, but a visitor can meet it.
- **Cause (live logs, all ten with the same stack):** the first request for a route loads its code, later ones wait for that load.
  When Cloudflare stops the first one, nobody finishes the load, and each later request is ended with "code had hung".
- **Reproduced** in the local Worker by leaving the first load unfinished: 12 of 12 later requests answered 500. The database
  client had the same weakness: 6 of 6 later requests answered 503.
- **Fix:** a load that another request finds unfinished is started again. `scripts/cf-load-recovery.mjs` changes the finished
  bundle (module wrappers, Turbopack's cache, Next's `LazyModule`, Prisma's query compiler) and stops the build if the tools'
  output no longer looks as expected; `src/lib/server/shared-start.ts` does it for our database client. After it: 12 of 12 and
  6 of 6 answered 200.
- **Also:** reading an uploaded picture took 1068 ms of CPU in one of the stopped requests. A 1.8 MB picture now takes about 30 to
  70 ms instead of 170 to 250 ms in the local Worker (the first read after a start: 170 instead of 230). This is still more than
  the Free plan's 10 ms.
- **Not removed:** Cloudflare can still stop single requests on the Free plan (BUG-002). The fix keeps one from breaking others.
- **Tests:** `tests/unit/cf-load-recovery.test.ts` (fails to recover without the change, recovers with it).

## BUG-063 to BUG-066 — wallet, account and what the browser remembers

- **BUG-063, cause:** the wallet library reconnects the last wallet of the browser without asking who is signed in, and signing out
  only ended the session. Reproduced on 2026-12-26: 4 of 4 tests failed on the live code.
- **Correction:** `src/lib/client/account-device.ts` records for which account a wallet was connected. An automatic connection waits
  for the server's answer about the session and happens only for that account; a wallet of someone else is let go of. A wallet the
  person picks stays. An open tab follows a change made in another tab, and the page is drawn anew when an account is left.
- **BUG-064:** the same file puts personal entries away under the account's id and brings them back. Work begun before signing in stays.
  Signing out also ends this browser's push subscription. A deleted account leaves nothing behind in the browser.
- **BUG-065:** after 12 s without an answer the window says what to do and offers a reload; the other wallets stay usable. Links:
  MetaMask from its documents; OKX, Bitget from search results of their documents (the pages could not be opened from here).
- **BUG-066:** state is tied to the wallet it was read for; the queue is emptied and the panels start anew when the wallet changes.
- **Tests:** `tests/unit/account-device.test.ts` (13), `tests/e2e/account-switch.spec.ts` (7, no sign-in). The owner asked for no
  sign-in with test accounts, so the signed-in browser tests and the browser matrix were **not** run on this change. Not verified:
  two real Google accounts one after the other, and any real wallet app.

## BUG-067 to BUG-071 — amounts, confirmations, blocked storage

- **Found by** reading every page that signs a transaction, on 2026-12-26, after the owner asked for all bugs to be looked for.
- **BUG-067:** `src/lib/number-input.ts`, used by the shared `Input` for every amount and number field. A single comma is a decimal
  sign (too little is the safe reading); full groups of three are thousands. `parseAmount` refuses unclear commas.
- **BUG-068:** `waitForConfirmation` keeps asking until its time is over, and looks once more before it says "expired".
- **BUG-069:** `src/lib/client/device-store.ts` replaces direct use of localStorage in the affected pages.
- **BUG-070:** the wizard keeps the sent creation and asks the server about it until its status is final.
- **BUG-071:** late answers are dropped, the minimum shown is kept within 2 % as on the main swap form, spent and pending copy orders
  are counted together, and failed reads say so with a "try again" button.
  The bot panels are cleared when the wallet changes, and a swap quote counts only for its own pair, amount and slippage.
- **Tests:** `number-input.test.ts`, `send-tx-errors.test.ts`, `token-builder.test.ts`, `tests/e2e/amount-input.spec.ts`.

## BUG-072 to BUG-079 — what is on screen belongs to what the page names

- **Found by** reading the remaining pages on 2026-12-26 and 27, after the owner asked again for every bug that is left.
- **BUG-072, 073:** `use-mint.ts` is the one place that reads a token's mint account; its answer carries the token and the network it
  belongs to, and "no such token" and "no answer" are two states. `lockDays` refuses an empty field.
- **BUG-074:** `plainNumber` in `number-input.ts`. **BUG-075:** `use-market-batch.ts` asks in groups of 100.
- **BUG-077:** `use-scan-network.ts`: with an address in the URL, the URL alone names the network. **BUG-078:** only the newest
  question about the session may answer.
- **Tests:** `plain-number.test.ts`, `curve-client.test.ts`, `tests/e2e/right-answer.spec.ts` (signed out, fixed answers).
- **Not verified:** everything that needs a signed-in account or a connected wallet (the owner's rule: no sign-in with test accounts).

## BUG-080 to BUG-086 — security review from sign-in to trading

- **Found by** reading sign-in, sessions, accounts, API routes, transfers, swaps, launches, vaults, administration and workflows on
  2026-12-27, after the owner asked for the audits and all security work to be completed.
- **BUG-080:** `decodeProposalAction` (`src/lib/solana/squads.ts`) reads recipient, token and amount from the proposal's own
  transaction. The page shows those, warns when a note differs or the proposal is something else than a transfer, and
  `verifyShownAction` reads the chain again in the browser before "approve" and "execute". A note is accepted only from the wallet that
  made the proposal and only when it equals the chain. No misuse was looked for in, or seen from, production data.
- **BUG-081:** `served.ts` names the accounts that jobs work for. **BUG-082:** `createSession` ends the session of the browser's cookie.
- **BUG-083:** `read-body.ts`, `client-ip.ts` (one IPv6 network counts once), `write-limits.ts`, a budget per address in the Worker, a
  bound on new kinds of browser reports and on pictures in the database; error entries not seen for 90 days are removed. Ending
  sessions, revoking keys and switching automation off are deliberately not limited.
- **BUG-086:** `agreedFee` in `fee-treasuries.ts`. **Notices:** the owner of an account is told of a removed wallet and a new API key.
- **Workflows:** actions are named by commit; every workflow's token can only read unless it needs more.
- **Read and found in order:** sign-in nonce and Google state, redirects, same-origin check, second factor, webhook targets, uploads,
  other people's records, checks of swap, limit and recurring orders before signing, launch and sale transactions, refunds, roles,
  deletion of an account.
- **Tests:** `vault-proposal-content`, `abuse-limits`, `suspended-access`, `fee-treasuries`, `workflow-supply` (unit), `squads.svm`.
- **Not verified:** the signed-in pages in a browser and real wallet apps (the owner's rule: no sign-in with test accounts). This is a
  review by the project itself, not an independent audit; that is still required before Mainnet.

## BUG-087 to BUG-089 — how pages read

- **Found by** opening 54 pages as a guest on a phone and a computer size (Persian), and trying search, market sorting and filtering,
  token page and chart, token and wallet scanner, trust score, both simulators, sale check, support search, network dialog, wallet
  list and notifications. No page error, no sideways scrolling, no failed request of the site itself.
- **BUG-087:** `formatMoney`, `formatNumber` and `formatPct` (`src/lib/utils.ts`) wrap short amounts for Persian and Arabic, so that they
  keep their order inside left-to-right cells. **BUG-088:** `settings-center.tsx` uses the same sign-in card as other pages.
  **BUG-089:** `CardHeader`, `Notice`, the fees page and the sign-in page. Main buttons, page labels and digits are now the same everywhere.
- **Tests:** `currencies.test.ts` (unit), `tests/e2e/ui-polish.spec.ts` (guest).
- **Not verified:** signed-in pages in a browser, real wallet apps, Firefox and the Safari engine.

## BUG-090 — Phantom blocks the test purchase

- **Seen:** 2026-12-27 08:15 UTC on the owner's iPhone, in Phantom's own browser, on the trade page (test PH-1). Screenshot by the owner.
- **Correction of the first note:** it said that the block came at the connection. That was wrong: it rested on a filtered log list taken
  in the same minute. The full list (run 52086285476) shows a signed-in visitor (`/api/notifications` 200) and, from 08:15:43 to
  08:15:44, five calls to the Devnet RPC after a pause, the pattern of a confirmed purchase: pool read again, block hash, simulation.
  So connection and sign-in worked, and the block most likely came at the approval of the **transaction**. Nothing was sent.
- **The transaction itself:** the same purchase (0.02 test SOL, fee line included), rebuilt with the site's code for a wallet of the
  earlier tests: 760 bytes, one signer, simulation on Devnet passes (41,490 units), on Mainnet it fails (`InvalidAccountForFee`).
  The wallet library names Devnet to the wallet for the site's RPC address (`getChainForEndpoint`).
- **Cause:** not proven. Phantom's help page gives this warning for transactions that it cannot simulate. Two candidates: Phantom was not
  set to Devnet (Testnet Mode), or the address has not been reviewed by Phantom.
- **Next:** the owner repeats the purchase with Testnet Mode on and Solana Devnet chosen. Same warning: review form of Phantom.
  No warning: the site should say this before the approval, not only in the wallet menu and the guide.
- **Effect:** PH-1 is not done. Testers with Phantom may see the same warning; do not tell them to pass it.
- **Update, 2026-12-27 09:15 UTC:** the owner bought again. The purchase is on Devnet, final, without an error:
  `3GvPvGsw2LA789ymuR5cL6oNV51wWSzh65NCdvc51Mq4xTuURdoVvc6rzE9qy53Fi7TB4s5Vf2WHLS1JteLzQDaT`, 0.008965104 test SOL into the pool, OZRAN fee
  0.000026895 SOL (0.3 %) to the treasury. The server's log shows that this one came from a desktop Chrome, not from the iPhone. So
  the purchase itself is proven, the approval on the iPhone (PH-1) is not.
- **Change on the site (released with `a342eea` (2026-12-27 09:32 UTC)):** next to each button that opens the wallet (pool trade, curve trade, new curve, sale, new
  token, token management) a person with Phantom on Devnet reads that Testnet Mode and Solana Devnet must be on, and not to approve
  if the warning stays. The same text follows a refusal. `tests/unit/signing-notes.test.ts`.

## BUG-091 — a trade missing in the history without a word

- **Seen:** the purchase of 09:15 above. `/api/trade/record` answered 403 at 09:15:42; the page showed only the success message.
- **Cause, from the code:** the wallet that paid is not linked to the account that was signed in. The server is right to refuse (a
  history holds only the person's own wallets) and had saved the fee receipt. The page threw the refusal away.
- **Correction:** before the trade the page says that this wallet is not linked, with a button to link it. After a refused record it
  says so, links on request and records again. Other failures are shown too, with "add again".
- **Tests:** the note, with stand-ins for wallet and account. The whole way with a signed-in person was **not tried** (no sign-in with
  test accounts, the owner's rule).

## BUG-092 — chart and trades lost to one refusal

- **Seen:** 2026-12-27 09:14:55, 09:14:56 and 09:15:14 UTC: 502 on `/api/market/trades` and `/api/market/chart` in the owner's visit.
  The exact answer of the provider is not in the log.
- **Cause, from the code:** the largest pool of a token was asked for every minute from one source. Its refusal ended the request before
  the browser could be told to ask the public API itself. The trades had no such way at all.
- **Correction:** the pool is kept for half an hour and has a second source; the trades use the same way out as the chart, and the
  browser finds the pool itself when the site knows none. Never made-up data: without an answer the page says that it failed.
- **Tests:** five in `tests/unit/market-pool.test.ts`, one in `tests/e2e/market-trades-direct.spec.ts`. On the live site at 09:33 the
  provider refused all four of our requests; none answered 502, and the page showed 25 trades. **The chart failed on that visit**: the
  provider refused the browser too. Its refusal has no CORS header, so the page saw "Failed to fetch", showed that and gave up.
- **Second correction (`035d47b`, 09:45 UTC):** the browser tries three times (pauses of 3 and 9 seconds), and what it shows in the end is
  the site's own message in the reader's language. Three more tests in `tests/unit/gt-direct.test.ts`. Two live visits at 09:46: chart and
  25 trades both times; in the first the browser was refused twice and then got the data.
- **Limit:** prices, search and lists still depend on the keyless services (BUG-019, Jupiter key).

## BUG-093 to BUG-095 — buttons that seemed to do nothing

- **Seen:** 2026-12-27, a check of all buttons asked by the owner. A guest click test on 54 pages (desktop and phone, about 530 clicks)
  found no dead button. Reading the code of the forms found submit buttons that stay grey without a word, among them the answer to a
  support ticket, which stayed grey for a text of fewer than five characters.
- **Correction:** `src/components/ui/still-needed.tsx`, next to the button, names the fields that are still missing, with the least
  length, in 7 languages. An answer in a ticket may be one word, in the browser and on the server. The lock form says when the token does
  not exist or the chain did not answer, with a way to try again. Wrong addresses in vaults and copy trading are named under the field.
- **Tests:** four in `tests/unit/still-needed.test.ts`, one step in `tests/e2e/launch-wizard.spec.ts`.
- **Limit:** forms behind the sign-in were checked by reading the code, not in a browser (no test accounts, the owner's rule).

## BUG-019 — second part, 2026-12-27

- **Measured:** 24 hours to 10:41 UTC, 22 of 270 market requests answered 502 (8.1 %), 20 of them within three seconds of another market
  request: short bursts that Jupiter's keyless service refuses (run 52096420941).
- **Correction:** the page asks again by itself, after about 3 and 7 seconds, while the placeholder is still there. An error is shown only
  after the third refusal. Not for the chart and the trades, where the browser asks a second source at once (BUG-092). Data that is on
  screen is not touched.
- **Tests:** `tests/unit/upstream-retry.test.ts`, one test in `tests/e2e/search-errors.spec.ts`.
- **Limit:** the number of refused requests will not fall, it can even rise a little; visitors should see fewer errors. The real cure is the
  owner's Jupiter key.

## BUG-096 — two pages above the 50 calls of one request

- **Seen:** left open with BUG-056. A Trust Score needs about ten calls, and the portfolio risk made twelve scores in one request. The
  copy signals read up to 15 transactions for each of ten wallets.
- **Correction:** the page asks for three scores at a time and adds them up; it says how many tokens could not be read. The signals spend at
  most 40 calls, newest trades first; what was read once is kept, the rest follows with the next refresh, and a line says so. If nothing
  could be read, an error is shown instead of "no recent trades". Followed wallets 11 to 25 were never read; now they are. A trade that is
  only read later is not announced as new. The record of a wallet looks at 40 transactions instead of 60, which one request can carry.
- **Tests:** `tests/unit/call-budget.test.ts` (refuses every call after the 50th).
- **Limit:** retries after a refused call also count, so a bad moment of the public Solana service can still leave gaps; they are now named.

## BUG-097 — security reports of browsers

- **Seen:** `POST /api/csp-report` answered 400 twice, exactly a minute apart. Chrome sends the reports of a minute together, about 700 bytes
  each. The route took 16 KB. The body itself is not logged, so the cause is likely, not proven.
- **Correction:** 64 KB. The registration of the site's own `/sw.js` is no longer stored as a finding.
- **Tests:** `tests/unit/csp-report.test.ts`.

## BUG-098 to BUG-104 — buttons that did nothing, and second clicks that did something twice

Found on 2026-12-27 by reading every component of the signed-in part, at the owner's request. Released with `133a4dd` (15:00 UTC). By the owner's rule nobody signs
in with a test account, so these are proven by unit tests, guest browser tests and reading, not by a signed-in visit.

- **BUG-098.** `src/components/ui/confirm.tsx` replaces the browser's `confirm()` in 17 places. `client-dialogs.test.ts` reads the
  source of every component and fails when `confirm`, `alert` or `prompt` of the browser comes back.
- **BUG-100, BUG-101.** One rule for both: after the chain has done something, a failure of our own server is reported, and the
  form that would do it again is not left open. Both could happen on Devnet only; Mainnet is off. No case is known.
  BUG-101: a sale that never reached the chain is recognised by the block height, and then the form is offered again.
- **BUG-104.** Error with "try again" in place of an endless grey box: emergency switches, user dialog, fee history, sale activity,
  reviews, curve settings. A picture can be chosen again after a failed upload. No double sending: webhooks, watch lists, price
  alerts, account deletion. The Google line in the settings no longer says "not linked" when the answer is missing. Unlinking a
  wallet asks first; ending the other sessions says that it is done. Market tokens in a watch list open the market page. A fixed
  priority fee clears the typed one. Field errors in the token description form. Same user name asked for twice at once: the reason
  instead of a general text. Text with an unfilled `{symbol}`: `client-dialogs.test.ts` now checks the values of every text.

## BUG-105 to BUG-108 — the second click after a slow network, and buttons inside wallet browsers

Found on 2026-12-27 in a second reading of every form that signs something, the routes behind them, and by pressing up to 14
buttons on each of the 50 public addresses at phone size. Released with `62f336d` (15:35 UTC). By the owner's rule nobody signs in with a test account.

- **BUG-105.** The rule is now the same everywhere: when it is not known whether something signed has happened, the form is
  emptied, balances and lists are read again, and the person is told to look before trying again. A new vault that could not be
  added to the list opens the form that adds it, with its address filled in, instead of the form that makes and pays for another one.
  No case is known. Limit and recurring orders are Mainnet only, which is off.
- **BUG-106.** `copyText` falls back to copying a selected text field, placed inside the open dialog, because a dialog takes the
  focus back from anything outside it.
- **BUG-108.** Curve and lock errors say what happened (not confirmed yet, wallet changed, no network) instead of "something went
  wrong". A vote with a wallet that cannot sign messages did nothing and said nothing. Saving a tracked wallet could be sent twice.
  The install button could stop working after one refusal of the browser. The name dialog of the watch lists could be closed while
  saving. The vault page reads the proposal again after a failed vote. Limits of 30 a minute for new price alerts and for the check of a created token.

## BUG-109 to BUG-112 — how long a sign-in lasts, and to which account something is linked

Found on 2026-12-27 in a new reading of sign-in, sessions, linking and headers. Released with `71db709` (16:38 UTC). No misuse is known.

- **BUG-109.** The end is counted from the sign-in and is checked against the day of the sign-in too, so sessions made before the release follow it.
- **BUG-110.** The account id is kept with the request (the sign-in challenge, the cookie of the Google flow) and compared when the answer arrives. Linking sends a security notice.
- **BUG-111.** Google identities are told apart by `sub`. A new identity with an address whose account already has one gets an account of its own, without the address and without administrator rights from it. A suspended account stays closed.
- **BUG-112.** All answers of "Link Google" go back to the settings, which show them once.
- With it: `Cross-Origin-Opener-Policy`, `/.well-known/security.txt`, explorer windows opened without a handle on ours.
- Looked at and left: a `connect-src` rule (wallets run in the page and make requests of their own, so it could stop them from working), inline scripts (M-5), a limit at the edge (M-6, owner). `npm audit` found nothing on this day.

## BUG-113 to BUG-116 — the administration pages and the new vault

Found on 2026-12-27 in a reading of all administration components, which the rounds before had left out. Released with `26b88c4` (17:15 UTC). The
components were put on a temporary page of the development server, with made-up answers and no sign-in, and the page was removed again.
Correction, same day: the local run on the built Worker for this release did sign in. Three of its test files (`hardening`,
`failed-requests`, `weak-connection`) made 5 sessions with made-up accounts in the local test database, against the owner's rule. Production was not touched.

- **BUG-113.** `codeText()` turns the digits and drops spaces while typing. The server is unchanged.
- **BUG-114.** The form is emptied by its own buttons only. What was being written comes back after an edit. "Edit" brings the form into view.
- **BUG-115.** `usePageInRange()` goes to the last page there is, in eight lists.
- **BUG-116.** The threshold is never more than the number of members. It is shown in the form and checked in the browser against the transaction as before.
- With them: one test message for each press, and the buttons of the alerts wait for the answer. A reason typed for one emergency switch or
  expense and then left no longer waits in the next window. The question before a fee is saved names the fee, network and amount. Users open with
  the keyboard too. Three wide tables scroll on a phone. An expense without a date is not sent.
- Packages: Next.js 16.5.3, next-intl 4.17.5 and small updates of test tools and types.
- Looked at and left: OpenNext 1.21, Wrangler 4.177, Radix, icons and charts have newer minor versions. `npm audit` finds nothing in the
  present ones, and a new deploy tool is better not changed together with the framework.

## BUG-117 to BUG-121 — the Mainnet paths

Found on 2026-12-27 by going through swap, limit orders, recurring buys, token creation and vaults for Mainnet, one by one.
Released with `40f60f2` (18:11 UTC). Mainnet stays off
in production. Everything was read or simulated with a public address; nothing was signed or sent, and nobody signed in.

- **BUG-117.** `checkOrderTerms()` reads the order inside the transaction and compares owner, both tokens, amounts, end, number and interval
  with the form. It refuses a slippage on the price, a fee above 1 % and a second order. The total to receive is now computed with whole numbers.
- **BUG-118.** The field is a text field with a decimal keyboard. A value outside the limits is marked and is not used.
- **BUG-119.** Error 6001 of Jupiter's swap program gives the text "the price moved".
- **BUG-120.** Smallest order, no market and other refusals have their own texts in seven languages. Jupiter's recurring program takes only
  tokens of the older token program (seen in a simulation: error 3007), and the text says so.
- **BUG-121.** On Mainnet both transactions carry a limit of 200,000 units at 100,000 micro-lamports, 0.00002 SOL. The cost table and the fees
  page include it. Devnet transactions are unchanged.
- With them: the end of a limit order is written in the visitor's language.
- Also looked at, nothing found: the swap check for six pairs, Token-2022 included, the lists of orders, the guest pages with Mainnet chosen,
  and the creation fee of the vault program (0 today).
- Not tried: signing any of these with a wallet, creating a vault or token as a signed-in person, Firefox, Safari, a real phone.

## BUG-122 to BUG-129 — every Mainnet path with real data

Found on 2026-12-27, when the owner asked for all Mainnet tests before Mainnet is switched on. The transactions were built by our own
server from real data of the network, for public addresses, checked with the browser's own checks and simulated. Nothing was signed or
sent, no money was used, and nobody signed in. Released with `6aef4df` (19:22 UTC); Mainnet is still off.

| Path | Tried | Result |
|---|---|---|
| Swap with the 0.3 % fee | about 75 cases, 16 wallets: all SOL, a whole holding, Token-2022, tiny amounts | All that could be built passed, but one whose price moved meanwhile (it has its text) |
| Cancel a limit order, a recurring buy | 5 and 7 real open orders | 9 passed; 3 belong to wallets without any SOL |
| Create a token, mint more, give up rights | 14 | All passed, at most 830 of 1232 bytes |
| Vault: create, propose, vote | 3, 8, 3 on real vaults | All passed. Carrying out a payment was not seen on Mainnet: the one approved proposal found lacks the tokens. LiteSVM tests cover it |
| Record a trade | 12 real signatures | 8 written, 2 rightly refused, 2 not answered by the public node |
| Outside requests for one page answer | portfolio, scanner, wallet, copy, trust | 5 to 16 of the 50 allowed |

- **BUG-122.** All readers name version 1. A test reads the source and fails for one that does not.
- **BUG-124, BUG-126.** Above 5 % of loss the person has to say yes, for that quote or that price only.
- **BUG-127.** `referencePrice()` asks for a larger amount until the answer has enough digits. Compared with the market on the day: right for BONK and SOL.
- With them: recurring buys and limit orders warn about a token Jupiter has not verified, as swaps do.
- Not tried: a signature of a real wallet, anything that needs an account, Firefox, Safari, a real phone.

## BUG-130 to BUG-132 — ready for the mint of $OZRN

Found on 2026-12-27, when the owner asked for the mint to be made solid. No token was made, nothing was signed or sent.
Released with `ff35b4f` (20:12 UTC).

- **BUG-130.** Every token's name file and picture come from the database. In the outage of December 2026 (BUG-022) wallets would have shown
  a token without name or picture. The Worker now keeps the last good answer in Cloudflare's cache for up to seven days and gives it only
  when the app answers with an error. A removal by staff ("not found") drops the copy in the data centre that saw it. The cache is per data
  centre and does not exist on the `workers.dev` address, so for $OZRN itself the files become part of the release.
- **BUG-131.** "Create" first looks for a creation already sent for the same symbol and network and asks about that one. Once such a token is
  confirmed on the next visit, its text leaves the form.
- **BUG-132.** Seen on a local Worker with the address of another token set. The plan now has its own text for the time after the mint.
- New tools: `scripts/check-ozrn-mint.mts` (tried on real tokens of others: refused, with the reasons) and `scripts/pin-token-metadata.mjs`. The
  steps are in `docs/OZRN_TOKENOMICS_SCENARIOS.md`, section 4.
- Not tried: a signature of a real wallet, the Token Creator as a signed-in person, the copy inside Cloudflare's own network.

## BUG-133 and BUG-134 — visitors start on Mainnet, and a Jupiter key

2026-12-27, released with `4b18655`. The owner ordered the site to be made fully active for an announcement.

- The default network is now Mainnet while `ENABLE_MAINNET` is `true`; with `false` it is Devnet again without another change. A device that
  never chose a network reads once that the money is real and can go to Devnet with one button. Before, Mainnet was reached only through a
  confirmation.
- **BUG-133.** Launchpad sales, curves and locks run on Devnet only. Their pages now say so on Mainnet and offer the switch. The step "Create a
  test token" of the overview switches to Devnet first: otherwise it would have opened the form for a real, paid token.
- The network row in Settings showed a stored value that nothing used; it now shows and changes the network in use, with a confirmation.
- **BUG-134.** 401 and 403 with the key: the same request without the key. 429 with the key: the same for reads and for building an unsigned
  swap; creating, cancelling and sending an order are not moved, because their steps belong together. The key is never logged.
- Tried: 993 unit tests, 220 guest browser tests, 25 pages in two languages at phone size with Mainnet as the start. Not tried: the sale notice
  in a browser (no approved project locally; it is rendered in a unit test), anything signed in, a signature of a real wallet.

## BUG-135 to BUG-139 — the money paths of Mainnet, read line by line

Found on 2026-12-27, when the owner asked for everything on Mainnet to be gone through line by line. Read: swap, pool trade, limit orders,
recurring buys, copying by hand, token creation, vaults, the checks before signing, fees and receipts, the RPC proxy.

- **BUG-135.** The quote timer depended on the state of the review. The figures now stay as they were read while the review is open or a swap
  is under way; a try that fails reads new ones, and so does a review opened on a quote older than 20 seconds. An answer that arrives after the
  amount was emptied is dropped.
- **BUG-136.** 401, 403, 429, 5xx or a broken connection: a read is asked once more at Solana's public endpoint. A body that holds a
  `sendTransaction` goes out exactly once, to the configured endpoint.
- **BUG-137.** Both order lists have pages. Symbols come from the market provider and from OZRAN's own tokens; a token that is not verified shows
  its address next to the symbol. The market price is read every minute while somebody is there; a price older than five minutes is not used, and
  the form says that there is nothing to compare with. A cancellation whose outcome is unknown reads the list and the balance again.
- **BUG-138.** The address, name and kind (no key) are kept on the device after the signature and registered on the next visit to the vaults page.
- **BUG-139.** Also: the copy window shows the token and its address and warns when it is not verified (released with BUG-140); the amount cannot be changed while the wallet is asked, and a pool trade with a high price impact needs its own yes, as a swap.
- Tried: 1010 unit tests, 72 integration tests, 221 guest browser tests, and the swap, order and copy windows with a made-up connected wallet that
  never signs (temporary page, not in the code). Not tried: anything signed in, the recovery of a real vault, a signature of a real wallet.

## BUG-140 — a portfolio without prices was worth $0

Found on 2026-12-27 while the release of BUG-135 to 139 was on its way. The total is now empty ("—") when nothing has a price, and a price or a name
that one wallet's reading knows counts for all. Tried in unit tests only: the page needs an account.

## BUG-141 — addresses asked for by scanning programs ran the app

Seen in the daily check of 2026-12-28: from 04:15:50 to 04:16:04 UTC one program asked for about 250 addresses such as `/.env`, `/api/.env` and
`/phpinfo.php`. Every one that was answered got 404 (nothing was found; the site has no such files), but each ran the whole app, and 210 were stopped
at the CPU limit of the free plan (error 1102). No request of anybody else failed in these seconds. The danger is that a longer visit of this kind
takes the site down for people too.

Correction: addresses with a part that begins with a dot (except `/.well-known/`) or with `.php` are answered with a small 404 before the app runs
(`probePath` in `src/lib/server/edge-fast.ts`). Of the 210 stopped requests, 196 have such an address. The others (`/credentials.json`, `/phpinfo`
and the like) still go to the app. A rate rule at Cloudflare (M-6) would cover them; only the owner can set it. Tried on 2026-12-28 on the built Worker,
locally: 200 such addresses all got the small 404, the home page, the trade page, `/api/health` and `/.well-known/security.txt` answered as before; 1015
unit tests and 64 guest browser tests passed (two more failed for the known reasons of the local set-up).

## BUG-142 — Persian and Arabic were shown in Arial
`next/font` adds a face named "Inter Fallback" behind Inter; it is Arial with changed measures. Arial has Arabic and Persian letters, so the browser never reached the font listed after it. The test machine has no such Arial, so its pictures looked right.
Correction: for Persian and Arabic the font of the language stands first in the text, heading and figure lists (`src/app/globals.css`), without an Arial fallback of its own. Persian now uses Estedad (Open Font License), with its own figures.
Checked: the computed font list in both languages, pictures at phone and desktop size. Not checked: a real iPhone.

## BUG-143 — an iPad was offered browser extensions
Safari on an iPad calls itself a Mac. The wallet window therefore showed "Not installed / Install" and no way into the wallet apps. Correction: a Mac with a touch screen counts as a phone or tablet in `wallet-button.tsx`, as already done for downloads and notifications.
Checked: a browser that calls itself an iPad. Not checked: a real iPad.

In the same release: a wallet that is connected but not linked to the signed-in account is offered "Link this wallet" (it said "Sign in with wallet"); on Mainnet, a transaction that Phantom does not send is followed by the advice to turn Testnet Mode off; the first-steps card on Mainnet speaks of a real token and opens the Mainnet form.

## BUG-144 — an action stopped before the wallet opened
Seen on 2026-12-28 in a trial through the live site's own Mainnet address, with the site's own sender and a stand-in for the wallet
that never signs: 1 of 6 actions ended with `SIMULATION_FAILED: "BlockhashNotFound"`. A separate run of 16 small transfers did not
show it, so it comes and goes. **Cause:** before the wallet opens, the site runs the transaction as a trial. The library asked for a
blockhash and then for the trial in two calls; behind Mainnet's address are many nodes, and one that is a moment behind does not know
the blockhash the other gave out. **Correction:** the node uses a blockhash of its own for the trial (`src/lib/solana/simulate.ts`),
for tokens, pools, vault transactions and the launch cost. The transaction the wallet signs is unchanged, and a transaction that would
really fail is still stopped. **After:** 30 of 30 creations with the exact $OZRN values, and pool, swap and authority changes, reached
the wallet step. Nothing was signed or sent.

## BUG-145 — a signed transaction refused by a node that is behind
Same cause, one step later, for wallets that hand the signed transaction back to the site. Found by reading, not seen live. The site
now passes the same signed bytes on again, at most twice, and only when the answer was that the blockhash is unknown: then nothing had
been sent, and the same signature can never count twice. Any other answer is still never repeated.

## BUG-146 — no priority fee on token changes, pools and pool swaps
Creating a token had one since BUG-121; giving up an authority, making metadata permanent, minting more, making a pool, pool swaps and
burning LP had none. Pools and pool swaps also set a compute limit, which can keep a wallet from adding its own. Now 0.00002 SOL
(0.00004 for a new pool), on Mainnet only.

## BUG-147 — the price of a new pool
The review showed Raydium's 0.15 SOL but not the deposits for the pool's accounts (measured on Mainnet: 15,596,775 lamports). It now
shows them and the total. The fee is read from the settings the pool will really use, and if it differs at the last moment, nothing is
sent and the new amount is shown.

## BUG-148 — a database that wakes too slowly

- **Seen:** 2026-12-28 at 06:00, 07:00 and every full hour from 11:00 to 18:00 UTC. Price alerts (10 times), webhooks (10) and copy automations (6) ended with code 58000, "Timed out while creating a new server connection", after about 15 seconds. None in the two days before, none from 18:30 on the same day to 2026-12-29 04:42.
- **Always the first job after a sleep, always at minute 0, never at minute 30.** The monitor a minute later found the database every time. So the database was waking, only too slowly.
- **Cause:** not proven. The pattern fits many sleeping databases of the provider being woken at the same full hour; its side cannot be seen from here.
- **Effect:** no request of a visitor failed (0 of 1,289). No alert, webhook or automation was waiting, so nothing was late. With alerts in use, one could have come up to 30 minutes later than usual. A visitor in such a minute would have waited about 15 seconds and read "Unexpected server error".
- **Correction:** code 58000 is now known as "database not reachable": status 503, a clear message, "try again in 60 seconds", and no attempt to write the error into the same database.
- **If it comes back:** move the jobs' slots away from the full hour (`db-wake.ts`). The hourly part of the monitor and the privacy clean-up of 03:31 depend on the present minutes and must move with them.

## BUG-149 — the Telegram bot in groups

- **Seen:** 2026-12-29, minutes after the first release: the owner's scans in a private chat worked, those in a group did not. The log shows that Telegram delivered the group messages (three calls, all 200) and that no scan was started.
- **Two faults that fit, which of them it was is not proven** (the log of that release did not say what kind of message came): an administrator who writes anonymously, or a person who writes as a channel, is sent by Telegram as a stand-in bot, and the bot ignores other bots; and `/scan` picked from the command menu is sent without an address, after which the address alone is a message that a bot in a group never receives.
- **Correction:** stand-ins with `sender_chat` are answered; the question for the address opens a reply, and a reply to the bot is scanned; direction marks copied with a command and a forgotten space no longer break it. The log now names the kind of chat and question, never a person, a chat or an address.
- **Confirmed:** 2026-12-29 21:01 UTC. A scan in the owner's group was answered. The log line says `"chat":"supergroup","ask":"scan","as":"chat"`: the message came from an administrator who writes anonymously, so the first fault was the one met. The second (the address sent as a reply to the bot's question) is covered by tests only.
- **Look at it:** production analytics, mode `bot`.

## BUG-150 — the scanner stated things the chain does not say

- **Seen:** 2026-12-29, while the public token pages were being made. For PYUSD and USDG the scanner said that a fee is withheld on every transfer and that every transfer calls an external program. The chain says: fee 0, no program set. For five tokens, among them SPX and PSOL, it said "no on-chain metadata found" although only the request had failed (rate limit of the public RPC).
- **Cause:** the scanner looked at the names of a mint's extensions, not at their state, and a failed metadata request was handled like an empty answer. The same lists went into the Trust Score (−15 for a hook without a program, −5 for missing metadata). Affected: scanner page, share picture, Telegram bot and Trust Score.
- **Correction:** `extensionUse()` tells in use, idle (an authority can turn it on) and off (nobody can). Idle ones have texts of their own in seven languages; a state that cannot be read still counts as in use. Metadata that could not be read is "unknown" and takes no points.
- **Tests:** `tests/unit/extension-use.test.ts`, with the states the chain returned; `trust-score.test.ts` corrected, because it expected the wrong −5.

## BUG-151 to BUG-155 — the guest test round of 2026-12-29

- **How:** 60 pages in five languages at 320 to 1280 px with axe-core; all 644 addresses of the sitemap; hostile input to the public routes; random taps and input on 27 pages; keyboard, back button, landscape, offline, blocked storage, no JavaScript, doubled text size; a slow phone (4x CPU, 1.6 Mbit/s). Nobody signed in: account pages were seen only as a guest sees them, and only in Chromium.
- **Causes:** the release list still held commits from before 2026-12-29, when the history of `main` began; `pageMetadata()` without a description inherits the layout's; three number rules of the simulator had no message of their own, so the library's English sentence was used as the name of a text; an address runs left to right inside a right-to-left page, so its field kept the room for the icon on the wrong side.
- **Added with it:** a picture of its own for each token page when it is shared (`scripts/og-token-images.cjs`), a search in the list of token pages, and the site's name for search engines.
- **Tests:** `tests/e2e/site-polish.spec.ts`, and new cases in `roadmap.test.ts`, `page-meta.test.ts` and `launch-sim.test.ts`.
- **Seen and left then:** heading levels skip from 1 to 3 in some cards of the app; the first load of the market moves the page a little (0.07, below the limit of 0.1). Both corrected on 2026-12-30 (BUG-158, BUG-159).

## BUG-156 — the language of a link is forgotten

- **Reproduction:** open `/about` (English), wait for the service worker, open `/fa/about`, then `/about`. Expected the Persian page; it was English. With the service worker blocked it was right.
- **Cause:** next-intl's middleware saves the language only for a request whose `Sec-Fetch-Dest` is `document`. A page load that the service worker passes on is not marked so. BUG-024 corrected the other direction (`/en/...`). The language menu was never affected: it saves the choice itself.
- **Correction:** the page saves its own language when it differs from the saved one (`src/i18n/remember-locale.ts`).
- **Test:** `tests/e2e/pwa.spec.ts`; it failed on the build before.
- **How it was found:** the Safari-engine run of 2026-12-30, where the title test ended on a Persian page. Chromium and Firefox had hidden it.

The other failure of that run was the test's own: Safari's engine reports every request that is cut off when a page is left as an error, and `amount-input.spec.ts` took that for a fault of the page.

## BUG-157 to BUG-160 — the guest round of 2026-12-30

- **BUG-157:** the link went to `/app/vaults/new`, which only the page for "any vault" answers. It now opens the list with the form for a new vault; the old address leads there too. Guests saw the sign-in card, so no visitor test had noticed. `tests/unit/internal-links.test.ts` reads every fixed address in the code and fails when only an "any id" page, or none, answers it. **Not seen signed in:** the form that opens from the link was checked by types and code only, because nobody signs in with a test account.
- **BUG-158:** cards appeared only after loading, or their placeholders had another height. The first steps are now drawn at once as a guest gets them, and stay hidden while loading for somebody who was signed in on this device; the other placeholders have the real heights. After it: 0.01 or less on the overview, market and transparency pages in English, up to 0.11 on `/security` before its own correction and 0.08 in Chinese after it. Test: `tests/e2e/layout-shift.spec.ts` (limit 0.1). The live site still showed 0.10 after the first release: its "you are on Mainnet" banner came late, which a local build with Devnet as its first network does not have. It is in the page from the start since `34079b3`; live after it: 0.000 to 0.003 on the overview, market, status and transparency pages. **Left:** on a slow first visit the Persian font arrives after the text and moves it (0.17 once on `/fa/about`, desktop).
- **BUG-159:** card titles are second-level headings now. Test: `tests/e2e/guest-a11y.spec.ts`.
- **BUG-160:** the list keeps what was set in the browser's own entry for the page, so only "back" restores it and a new visit starts clean. Its placeholder is as long as the list to come, so the place is kept. Test: `tests/e2e/market-back.spec.ts`. On the live site the place was right in 5 of 6 tries; one ended 472 px too high. It did not come back with four delays locally and two more tries live, and its cause is not proven.
- **BUG-161:** not a fault visitors could meet, because the roles exist on the live database. It may be the cause of TEST-5; that is not proven, because the name of that test was not kept.
