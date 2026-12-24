# Master overhaul: final engineering report

Date: 2026-12-23. Branch: `claude/master-overhaul`, compared with production `03a8fbf`.

**Deployed on 2026-12-23** (`50440c6`, then `cfd40fb`). LIVE today: `f81eb8e`, since 2026-12-24 04:57 UTC. This report
describes 2026-12-23. The current state is in `FINAL_RELEASE_VERIFICATION.md`; the release decisions are in `PRODUCTION_READINESS.md`.
 "Tested" means automated tests on a local production build with a local database.
"Independently verified" is claimed nowhere: no outside party has checked this work.

Companion documents: `MASTER_STATUS.md` (current state and next actions), `OZRAN_TOKEN_HUB.md`, `ROUTE_VERIFICATION.md`,
`TECHNOLOGY_EVALUATION.md`, `DATABASE_SLEEP.md`.

## 1. Summary

- **The production database works again since 2026-12-23, about 21:18 UTC** (BUG-022). It was down from 2026-12-22, about
  02:45 UTC. The owner created a new Neon project; the backup of 12-21 08:51 UTC was restored into it. The fix for the
  cause went live the same day (section 15); its effect on the real allowance is not measured yet.
- The branch adds the OZRAN Token Hub, a community page, announcements, French, a support role, translated notifications,
  a choice of display currency, and faster pages on phones.
- The audit kept most of the platform: it was working and tested. No large rebuild was justified.
- **Mainnet: NO-GO.** The blockers are in section 9.

## 2. Repository

| Item | Finding |
|---|---|
| Stack | Next.js 16 App Router, OpenNext on Cloudflare Workers, Prisma 7 with Postgres (Neon), two Anchor programs |
| Recovery point | Production is `03a8fbf`; local tag `recovery/pre-overhaul-20261223`; rollback target `4b7be67` |
| Baseline before work | Types and lint clean, 770 unit tests passed, 9 npm advisories (2 high) |
| Database change | Four new tables: `Announcement`, `RoadmapChange`, `AdminSecondFactor`, `AdminSecondFactorPass`. Additive; the old code ignores it, so a rollback stays safe |
| Program change | None. The Anchor programs are the same as in production |

## 3. Features and decisions

Readiness: **Devnet** = usable on the test network. Everything marked Devnet needs section 9 before real money.

| Feature | Before | Decision | What changed here | Limits | Readiness |
|---|---|---|---|---|---|
| Token Creator | Works on Devnet, 51 of 51 evidence checks | KEEP | French | No audit | Devnet |
| Token management | Works | KEEP | - | - | Devnet |
| SPL and Token-2022 | Both supported | KEEP | - | - | Devnet |
| Metaplex metadata | Works | KEEP | - | - | Devnet |
| Launchpad and curves | Works; Devnet evidence passed | KEEP | - | No audit; one upgrade key | Devnet; Mainnet off |
| Raydium | Pools and curve migration work | KEEP | - | - | Devnet |
| Jupiter | Works; the free tier sometimes refuses | FIX | Token picker shows the provider's error | Rate limit is external | Ready, waits for Mainnet |
| Trading Vault | Program and executor tested on Devnet | KEEP | - | No audit | Devnet, inactive |
| Copy trading | Works | FIX | Stop reasons are translated; its jobs no longer keep the database awake | Signals can take up to 30 min after the monthly limit | Devnet |
| Wallets and Phantom | Works | KEEP | - | iPhone with Phantom confirmed 2026-12-24; Android and Solflare not | Ready |
| Sign-in | Works | FIX | Fits small phones in Russian, French and Spanish; logo visible on phones | Needs the database | LIVE; a real sign-in worked on 2026-12-24 |
| Dashboard | Works | REFACTOR | Project card, announcements, market settings | - | Ready |
| Analytics | Works | KEEP | Display currency | - | Ready |
| Trust Score | Works | KEEP | - | A description, not advice | Ready |
| Launch Simulator | Works | KEEP | - | Estimates | Ready |
| Admin | Works | REFACTOR | Content tab, support role, sign-in within 12 h for changes | Second factor added later (section 13) | Ready |
| API | 173 route files | KEEP | 8 new routes; 503 with a clear code while the database is away | - | Ready |
| Database | Never slept | FIX | BUG-022 | 6 h history on the free plan | Restored in production on 2026-12-23; the sleep fix is live |
| Rate limiting | In place | KEEP | - | No Cloudflare WAF rules | Ready |
| Background jobs | Every minute | REFACTOR | Short slots every 30 min, sooner when there is work | Alerts can be up to 30 min late | Ready |
| Community | Links only | REBUILD | Own page, official links, announcements | Discussion group link missing | Ready |
| Token page (`/ozrn`) | One simple page | REPLACE | Token Hub at `/ozran` | No token exists | Pre-launch mode |
| Roadmap | 7 statuses | REFACTOR | Categories, history, releases; managed by administrators (section 13) | Texts change only in commits | Ready |
| Languages | 6 | REFACTOR | French; notifications and e-mails follow the reader's language | No native-speaker review | Ready |
| Notifications | Some raw English codes | FIX | All texts mapped and translated | E-mail needs a domain | Ready |
| Support | Tickets | REFACTOR | Separate support role | - | Ready |
| Deployment | GitHub Actions | KEEP | Creates one KV namespace | The Cloudflare token may need the KV permission | Ready |
| Security controls | Section 6 | KEEP | Staff replies follow the 12 h rule | CSP allows inline scripts | Ready |
| Multi-DEX migration | Not built | DEFER | - | - | Planned |
| `@solana/web3.js` 3.x | 1.x used | DEFER | - | See `TECHNOLOGY_EVALUATION.md` | Planned |

Nothing was removed except the old token page.

## 4. Bugs found, causes and fixes

| Bug | Cause | Fix | Test |
|---|---|---|---|
| **BUG-022 (P0)** production database down | Jobs queried it every minute, so the free monthly allowance ran out | Jobs run in slots; idle tabs stop asking; clear message | `db-wake.test.ts` and others |
| Home page text invisible for 5-6 s on a slow phone | The entrance animation needed all JavaScript | The animation runs in CSS | e2e: first text does not wait for JavaScript |
| Logo missing on the sign-in page on phones (**live today**) | Drawings shared one gradient id, and the first copy was hidden | Each drawing has its own id; the same for the gauges | e2e |
| Sign-in page wider than a small phone in Russian, French, Spanish (Russian and Spanish **live today**) | Step labels could not wrap | Labels wrap below the numbers | e2e, five languages at 360 px |
| Trade page jumps while loading (layout shift 0.22) | No placeholder for the form | Placeholder of the same height: 0.005 | measured |
| Staff replies ignored the 12 h sign-in rule | The route checked only the role | Same check as other admin changes | database test |
| Notifications showed codes such as `token_create` | Values were printed without translation | One shared mapping | unit test |
| Token picker showed "no market data" when the provider was busy | The error was swallowed | The provider error is shown | 3 e2e tests |
| Nine font files requested early on every page | Arabic fonts were preloaded for everyone | Preload only Latin; one variable Persian font | measured |
| **BUG-023 (P1)** the whole site shows "temporarily unavailable" when one late file, even the animated background, cannot be downloaded (**live since 2026-12-18**) | Parts loaded with `next/dynamic` had no answer for a failed download | Decorations are left out; a chart or the swap form shows a message and a retry in its own place. On `claude/lighter-pages`, not deployed | `weak-connection.spec.ts` (fails on the old code), `lazy-parts.test.ts` |

BUG-022 was called BUG-021 in the first commit; that number was already in use.

## 5. Architecture, interface and database

- **Architecture:** one service for site content; one mapping for notification texts; a wake flag in Workers KV; hub checks
  as a pure function with tests; shared page metadata.
- **Interface:** Token Hub, community page, home page in CSS motion, admin Content tab, settings for currency and charts,
  Persian font.
- **Database:** new `Announcement` table with an index; far fewer queries. A simulated month without users needs under 200
  hours awake, out of 400 available.

## 6. Security

- Fixed here: the 12 h rule for support staff. Two high npm advisories (`mysql2`) and the `terser` ones are gone.
- Announcement links and community links accept only https and expected hosts. An admin cannot replace an official account.
- **Two-factor for administrators:** built later, see section 13. A hardware wallet for the admin is still the stronger step and is
  the owner's action.
- **Smart contracts:** not changed, so not reviewed again here. Last run: 92 Rust tests passed; Devnet evidence passed. Open:
  no independent audit (H-4), one upgrade key (H-3).
- Still open: one admin browser wallet (H-2), inline scripts in the CSP (M-5), no WAF rate rules (M-6).

## 7. Test results

This table is for commit `6247f74`, 2026-12-23, unless another commit is named. **Results for the redesign that came after it
are in section 12.**

| Check | Result |
|---|---|
| TypeScript, ESLint, production build | No errors |
| Unit tests (`b19bb32`) | 809 passed, 1 skipped, 143 files |
| End-to-end, Chromium, desktop and phone size | 308 passed, 0 failed; includes 57 automatic accessibility page checks |
| End-to-end, Firefox in CI (`b19bb32`) | 278 passed, 6 skipped, 0 failed |
| End-to-end, WebKit in CI (`b19bb32`) | 304 passed, 3 skipped, 0 failed, **1 passed only on the second try** (`sale-room.spec.ts:13`) |
| Translations | 4,616 keys in 7 languages, 0 problems |
| Route check | 93 routes, 299 page loads, no broken page link (`ROUTE_VERIFICATION.md`) |
| Cloudflare build, run locally with `wrangler dev` | 13 addresses checked; all gave the expected status |

`6247f74` came after `b19bb32` and changes only which text is marked as the page heading.

**The WebKit test that needed a second try:** the page that verifies a launchpad sale did not show its passport card within
15 s. That page reads a real sale from public Devnet servers, and its code is the same as in production. A slow Devnet
answer is the likely cause, but it is **not proven**. Chromium and Firefox passed the first time.

**Phantom and wallets:** tested with a simulated Wallet Standard wallet and real signature checks. A real Phantom on a real
phone was **not** tested.

**Browsers:** WebKit in CI is the engine of Safari, not Safari on a real iPhone.

**Backup and recovery:** the nightly backup and its restore test passed every day up to 2026-12-21 08:51 UTC. They fail since
the outage. On 2026-12-12 the owner restored production into a separate Neon branch, and it worked. An encrypted backup has
never been restored into Neon itself, only into a test database.

**Dependencies:** `npm audit`: 0 critical, 0 high, 7 moderate. The 7 come from `@solana/web3.js` 1.x, in code OZRAN does not
load.

## 8. Performance

Local production builds of both versions, same machine, simulated slow phone (processor 4 times slower, 1.6 Mbit/s, 150 ms
delay), reduced motion, median of 5 cold loads. "Main content" is LCP. Each version is one run of the script, so small
differences mean nothing.

| Page | First paint, ms | Main content, ms | Layout shift | Fonts, KB (files) | JavaScript, KB |
|---|---|---|---|---|---|
| `/` | 1920 → 1520 | **6000 → 1520** | 0 → 0 | 282 (9) → 111 (3) | 555 → 558 |
| `/fa` | 2256 → 1620 | **6164 → 1620** | 0 → 0.001 | 282 (9) → 157 (4) | 549 → 558 |
| `/app` | 1640 → 1312 | 1640 → 1312 | 0.094 → 0.056 | 282 (9) → 111 (3) | 551 → 555 |
| `/fa/app/trade` | 1968 → 1268 | 6028 → 5528 | **0.219 → 0.006** | 282 (9) → 157 (4) | 568 → 570 |

- `/ozran` is new: first paint and main content 1260 ms, no layout shift, 602 KB of JavaScript.
- The trade form still appears only after its JavaScript has loaded. The JavaScript size did not go down; most of it is the
  wallet libraries.
- With animations on, the home page's text is also visible early, but the browser's own LCP figure still read about 5.6 s,
  because it ignores text that fades in and counts the live price list instead.
- These numbers do not describe Cloudflare or real phones.

Worker size: 33,370 KiB (7,140 KiB compressed) in a dry run; the live version is 32,050 KiB (6,848 KiB). Cloudflare's limit is
64 MiB uncompressed on every plan, and there is no compressed limit any more
([changelog](https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/)).

## 9. Priority matrix

**Critical before Mainnet**

| Item | Who |
|---|---|
| Database recovered, and a plan that cannot run out | Owner |
| Independent audit of both programs and the executor (H-4) | Owner, auditor |
| Upgrade authority moved to a Squads multisig (H-3) | Owner |
| Admin on a hardware wallet (H-2) | Owner |
| Legal review of terms, risk texts and the launchpad | Owner, lawyer |
| Real wallet test on real phones | Owner |
| Small real-money tests, after separate approval | Owner |
| A minimum pool size for the hub's `pool` check | Owner, engineering |

**Required before public launch**

| Item | Who |
|---|---|
| Deploy this branch; then 7 days without faults | Owner approval |
| Own domain and e-mail alerts | Owner |
| Cloudflare rate rules (M-6) | Owner |
| Decision on the free plans, using measured traffic (BUG-002, BUG-022) | Owner |
| Native-speaker review of the seven languages | Owner |
| Final tokenomics | Owner |

**Important after launch:** stricter CSP (M-5); move to `web3.js` 3.x; manual screen-reader test; an encrypted
backup restored into a real Neon branch; an outside uptime monitor (BUG-020).

**Optional:** multi-DEX migration, WebSockets, a third-party indexer, paid Jupiter access.

This report makes no claim of legal compliance.

## 10. Commits

| Commit | What |
|---|---|
| `691f9a8` | Token picker: show a provider error instead of "no market data" or an endless list |
| `d76bbce` | Let the database sleep between scheduled jobs (now numbered BUG-022) |
| `f146a25` | OZRAN Token Hub, community page, announcements and official links |
| `e0ee2e7` | Settings, roadmap history, admin safety and lighter fonts |
| `43a910b` | Token Hub: honest status and texts once an address is published, valid HTML in stat tiles |
| `c7a75a3` | French locale across the whole platform |
| `90e8d45` | Support role, and notifications fully in the reader's language |
| `b19bb32` | Phone fixes found by the full route check, faster first text, and the final documents |
| `6247f74` | Headings for screen readers on the sign-in gate, receipts and the Phantom return page |

| `a8cfc2a` | Documents and pictures |
| `8fc7179` | Trading terminal; trades on token pages |
| `d5c7938` | Redesign of dashboard, navigation, settings, admin, roadmap, support, documentation and My tokens |
| `132ef95` | Watched wallets: one RPC call per address |
| `5da5607` | Early typing kept; wide admin tables and the market page stay inside the screen |
| `dfc7aff` | Whole letters in gradient headings, unclipped totals, localised digits |

The commit after these holds only documents.

All changed files: `git diff --stat 03a8fbf..claude/master-overhaul`.

## 11. Remaining limits

- One WebKit test passed only on its second try (section 7); cause not proven.
- BUG-022's fix is live, but its effect on the compute hours is not measured. It is unknown whether idle Hyperdrive connections
  delay the database's sleep.
- The hub's after-launch mode was tested with simulated answers only.
- Price and wallet alerts can arrive up to 30 minutes late on the free database plan.
- Several third-party image hosts are blocked in the test environment, so those pictures were not seen.

## 12. Interface redesign

Built after sections 1 to 11. **Implemented and tested on the branch. Not deployed, not independently verified.**

| Page | What changed |
|---|---|
| Trade | Terminal on one screen: price, liquidity, volume, holders, chart with moving averages, recent trades, pools, order form. Phones get three tabs: order, chart, activity. On Devnet a note says that the market shown is real Mainnet data |
| Token page | Recent trades and pools |
| Dashboard | Own wallet, activity, transactions and notifications come first; market parts follow |
| Navigation | Six named groups, the same in the sidebar and the phone menu |
| Settings, Admin | Grouped list beside the content; one menu on phones. Admin opens with what waits for a decision |
| Roadmap | Progress bar, done and total per area, details on request. **No status was changed** |
| Support, Documentation | Search in guides and questions, grouped guides. Guides are readable without signing in |
| My tokens | Totals, search, actions on every card, next steps |
| Profile, portfolio, analytics, transactions, Creator Studio | Names in place of raw codes, layouts that fit a phone |

The home page, sign-in, Token Creator form, launchpad and market list kept their structure and got only fixes: they worked and
were tested.

**Faults found and fixed on the way**

| Fault | Cause | Test |
|---|---|---|
| Tab content ran left to right in Persian and Arabic (**live today**) | The component library was not told the direction | e2e, both languages |
| Words typed in the search box before the scripts arrive gave no results (new on this branch) | React does not hear early typing | e2e with scripts held back |
| Admin fee, revenue and error pages wider than a phone (branch) | Cards could not shrink | e2e, five sections |
| Market page 21 px too wide for a moment (cause also in the live code) | Entrance animation in 3D | e2e |
| Letters cut off at the bottom of the gradient headline, most visible in Persian (live today) | The gradient is painted only inside a tight line box | Looked at, no automatic test |
| Watched wallets: one RPC call per person, so a popular address could use up the rate limit (live today) | No sharing between watchers | unit test |

**Checks**

| Check | Commit | Result |
|---|---|---|
| TypeScript, ESLint, production build | `dfc7aff` | No errors |
| Unit tests | `dfc7aff` code | 820 passed, 1 skipped |
| End-to-end, Chromium, desktop and phone | `dfc7aff` code, before one dashboard width change | 336 passed, 0 failed |
| The same, only the pages touched last | `dfc7aff` | 134 passed |
| Firefox in CI | `5da5607` | 293 passed, 6 skipped, 0 failed |
| WebKit in CI | `5da5607` | 333 passed, 0 failed |
| Firefox and WebKit in CI | `dfc7aff` | Firefox 293 passed, 6 skipped; WebKit 333 passed, 3 skipped; 0 failed |
| 360 px width, 14 pages in 7 languages | `dfc7aff` | 98 loads, nothing wider than the screen |
| Route check | before `5da5607` | 93 routes, 299 loads; no script error, no sideways scroll. "Not found" answers only for records that do not exist or are private |
| Translations | `dfc7aff` | 4,749 keys in 7 languages, 0 problems |
| Cloudflare build, local `wrangler dev` | `dfc7aff` code | 16 addresses gave the expected status; 33,616 KiB (7,192 KiB compressed) |

One end-to-end run on the way had a failure in the watched-wallet push test. Cause: 53 rows left by earlier runs of that test
used up the public RPC limit. The test now removes its rows, and the job asks once per address.

**Speed**, measured as in section 8, one run, on the redesign before the last small fixes: `/` 1380 ms, `/fa` 1544 ms, `/app`
1292 ms, `/ozran` 1216 ms. `/fa/app/trade` first paint 1228 ms, main content 5492 ms: the terminal is still slow to complete
on a slow phone, because of the wallet libraries.

**Limits**

- The order form was not tested here with a real wallet or a real phone.
- Trades and pools come from GeckoTerminal's free service, which limits the number of requests. When it refuses, the lists
  say so.
- The new texts have no native-speaker review.

## 13. The rest of the prompt

A second comparison of all 38 sections with the code found the gaps below. **Implemented and tested on the branch. Not
deployed, not independently verified.** Commits `c0250e0`, `94f97f1`, `4957eaf` and `a897132`.

| Prompt section | What was missing | What is there now | Limit |
|---|---|---|---|
| Admin, roadmap | Status changes only in code | Admin → Roadmap: a public reason, a link for finished work, no completion of fund code before the audit, no edit or delete. Status list now also has released, testing and delayed | Texts of items change only in commits; the short list on the home page follows with a release |
| Admin security | No second factor | Authenticator app with recovery codes (`SECURITY.md` section 6) | Optional; off until each administrator turns it on |
| Admin, Token Hub | No display settings | Development status and four optional sections | No figure or address can be edited |
| Admin | No token and launch management | Admin → Tokens and launches: search, state of every curve, hide or show, retry a stuck migration, with a reason in the audit log; list of tokens created here | It changes only OZRAN's own records, never the chain |
| Admin | No view of flags and services; no abuse signals | Two read-only pages | Signals are hints; a shared network address is normal for families and offices |
| Treasury | No list of project wallets | One wallet per purpose, with balance and movements from the chain, on Transparency and in Admin → Revenue | None of the four exists or is set yet, so the page says "Not created yet". The live reading was not tested with a real OZRAN wallet |
| Notifications | No project news | A published announcement or a roadmap change appears in the notification list of accounts active in the last 60 days that want project updates | In the app only; at most 5,000 accounts |
| Token detail pages | No decimals, supply or metadata; source not named | Read from Solana, with the source named; if the chain cannot be read, only the provider's fields are shown, under its name | Mainnet tokens |
| Documentation | No guide for Phantom, fees, managing a token | Three guides in seven languages | No native-speaker review |
| Navigation | No way back on detail pages; nothing said when offline | Page trail; offline notice | - |
| Trading | The order form appeared only after all scripts | The form is in the first HTML | It still needs the scripts before it reacts |
| Curve buy (U-1) | Fee and first-buy deposits not counted | Counted before signing | The simulation still has the last word |

**Checks on this code**

| Check | Result |
|---|---|
| TypeScript, ESLint, production build | No errors |
| Unit and integration tests | 850 passed, 1 skipped. New: RFC 6238 test vectors; a code used twice, by three requests at once, after 12 hours; recovery codes; every staff route behind the second factor; hiding a curve and retrying a migration |
| End-to-end, Chromium, desktop and phone | 347 passed, 0 failed (before two display-only fixes on the launches page) |
| Firefox and WebKit in CI, `a897132` (final code) | Firefox 304 passed, 6 skipped; WebKit 344 passed, 3 skipped; 0 failed ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51417589142)). The first WebKit attempt hung while installing the browser, before any test; it was cancelled and repeated |
| Route check | 101 routes, 312 loads; no script error, no sideways scroll (`ROUTE_VERIFICATION.md`) |
| 360 px width, 17 pages in 7 languages | 119 loads, nothing wider than the screen |
| Translations | 4,952 keys in 7 languages, 0 problems |
| Cloudflare runtime, local `wrangler dev` | Second factor, admin pages, token page: 4 tests passed; final code 34,372 KiB (7,306 KiB compressed). Tokens and launches was not run in this runtime |
| `npm audit` | 0 critical, 0 high, 5 moderate |

One earlier run had two failures: an outdated number of guides in a test (corrected), and a fee test that broke because the unit
and browser tests ran at the same time on one database. Both pass when run separately.

**Speed**, measured as in section 8, one run:

| Page | First paint, ms | Main content, ms |
|---|---|---|
| `/` | 1340 | 1340 |
| `/fa` | 1532 | 1532 |
| `/app` | 1268 | 1268 |
| `/fa/app/trade` | 1256 | **5608 → 1256** |
| `/ozran` | 1172 | 1172 |

**Still not done, and why**

- Not possible here: real wallets on real phones, an external audit, legal review, native-speaker review, deployment.
- Needs the owner: final tokenomics, launch date, the four project wallets, the discussion group link, a domain and e-mail.

## 14. Page weight, database indexes, staging

A third comparison with the prompt (sections on speed, database, environments and clean code). **Implemented and tested on the
branch. Not deployed, not independently verified.**

| Prompt topic | What was wrong | What is there now | Limit |
|---|---|---|---|
| Speed | Every public page downloaded the wallet, account and form-checking code (31 files, 1,685 KB uncompressed on `/about`) and asked for a session | That code loads in the app and at sign-in. On public pages the wallet button downloads it when it is used, or at once for a visitor who connected before | The first press on the button waits for the download |
| Speed, server load | Links preloaded what they point to. A public page fetched the app's code in the background, and each visit to the home page made the server render six token pages nobody had opened | Links into the app, and links to one token, project, vault or receipt, preload on hover, touch or focus (`src/i18n/link.tsx`; every link since `claude/lighter-pages`) | Opening such a page by a quick tap starts loading at the tap |
| Speed | The token page loaded a 346 KB Solana library to check one address, and the chart library with no chart to draw | Neither is loaded before launch | - |
| Database | 9 of the foreign keys had no index: deleting a user or listing their contributions read the whole table | Migration `20261223210000_foreign_key_indexes`: 9 indexes, no change to data. A test fails if a new foreign key has none | Creating an index locks writes to its table for a moment; the tables are small. Not run on production |
| Environments | No staging | Configuration, manual workflow and guards that refuse the production database and address ([STAGING.md](STAGING.md)) | **Prepared, not created.** The workflow has never run |
| Clean code | 17 functions, components and constants nobody used | Removed | Names used only inside their own file are still exported |
| Documentation | 60 pages without a list; two outdated statements | [README.md](README.md) lists them; a test checks the list and every link between pages | - |

**Before and after**, local production build, fresh browser:

| | Before | After |
|---|---|---|
| JavaScript, compressed: `/`, `/fa` | 560 KB | 364 KB |
| JavaScript, compressed: `/docs/phantom` | 565 KB | 369 KB |
| All scripts of `/about` with background preloading, uncompressed | 2,049 KB | 1,208 KB |
| Token pages rendered by the server for one visit to `/` | 6 | 0 |
| Main content visible: `/`, `/fa`, `/docs/phantom` | 1348, 1528, 1112 ms | 1360, 1484, 1108 ms |

The time to the main content did not change: the text was already in the first HTML. What falls is the data a phone downloads
and the code it has to run. This was not measured on a real phone. The 2,049 KB was measured with the wallet code already split
but before the change to the links. `tests/e2e/page-weight.spec.ts` keeps the wallet code out of public pages and limits their
size.

**Checks on this code**

| Check | Result |
|---|---|
| TypeScript, ESLint, translations, production build | No errors |
| Unit and integration tests | 862 passed, 1 skipped |
| End-to-end, Chromium, desktop and phone | 355 passed, 0 failed |
| Firefox and WebKit in CI | [Run 51436443120](https://github.com/shahrozrzm/OZRAN/actions/runs/51436443120) on `8629ea1`: Firefox 312 passed, 6 skipped; WebKit 346 passed, 9 skipped; 0 failed. WebKit runs on the development server, so the page-weight tests are skipped there |
| Route check | 314 loads, 517 links; no script error, no sideways scroll. The Google sign-in link cannot be followed on this machine (no Google keys) |
| 360 px width, 17 pages in 7 languages | 119 loads, nothing wider than the screen |
| Cloudflare build | 34,058 KiB, 7,242 KiB compressed (before: 34,372 and 7,306). In the local Cloudflare runtime 17 tests passed: page weight, wallet connection, administrator pages, hiding a launch |

The first full run had two failures. Both were in the tests: made-up market data without the list of time frames, which the
server always sends, and the limit of 20 sign-ins a minute, reached because the whole suite signs in from one address
(confirmed by filling the limit on purpose).

## 15. Production deploy on 2026-12-23

Approved by the owner. Commit `50440c6`, live at 21:33 UTC. Mainnet and the Mainnet launchpad stayed off.

| Check | Result |
|---|---|
| Deploy with its checks, three migrations and live smoke test | [run 51441820951](https://github.com/shahrozrzm/OZRAN/actions/runs/51441820951): success; `DB_WAKE` bound |
| Backup after the migrations, with restore test | [run 51443428998](https://github.com/shahrozrzm/OZRAN/actions/runs/51443428998): 68 tables, 753 rows, equal to the source |
| Firefox and WebKit on this commit (local server in CI) | [run 51441820823](https://github.com/shahrozrzm/OZRAN/actions/runs/51441820823): success |
| 19 live pages and public APIs, one at a time | all answered 200 |

**Error 1102 after the deploy.** A check with two browsers at the same time (12 page visits) got error 1102 on many requests, and
a single visitor in the next minutes still did. After ten quiet minutes the same single visit made 74 requests with 0 errors.
Cloudflare's log: 77 of 483 invocations of this version were stopped up to 21:47 UTC, all during our own checks.

- Likely cause: our burst on new, cold instances used up the Free plan's tolerance (BUG-002). This is a conclusion from the
  timing, not proof.
- **Not known:** whether this release is worse than `03a8fbf` under the same burst; that was not compared. No real browser had
  visited the new version yet. `03a8fbf` had 0 errors in real browsers on 12-18 to 12-20.
- One visit to `/app` makes about 34 requests, 22 of them preloads of other pages. Loading those only on interest, as public
  pages already do, would leave more room. Done on `claude/lighter-pages` for every page (`PERFORMANCE_REPORT.md`, last
  section), and deployed at 23:07 UTC as `cfd40fb`
  ([run 51458730390](https://github.com/shahrozrzm/OZRAN/actions/runs/51458730390)). Results: `RELEASE_CANDIDATE_REPORT.md`.

**Not checked then:** a sign-in with a real wallet (done 2026-12-24, iPhone); the real compute hours of the new database (still
not known).
