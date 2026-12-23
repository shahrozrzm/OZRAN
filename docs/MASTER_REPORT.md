# Master overhaul: final engineering report

Date: 2026-12-23. Branch: `claude/master-overhaul`, compared with production `03a8fbf`.

**Nothing in this report is deployed.** "Tested" means automated tests on a local production build with a local database.
"Independently verified" is claimed nowhere: no outside party has checked this work.

Companion documents: `MASTER_STATUS.md` (current state and next actions), `OZRAN_TOKEN_HUB.md`, `ROUTE_VERIFICATION.md`,
`TECHNOLOGY_EVALUATION.md`, `DATABASE_SLEEP.md`.

## 1. Summary

- **Production has a P0 fault:** its database has been down since 2026-12-22, about 02:45 UTC (BUG-022). Sign-in and
  everything that is stored does not work. The fix is on this branch. Recovery needs a decision by the owner.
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
| Database change | One new table, `Announcement`. Additive; the old code ignores it, so a rollback stays safe |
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
| Wallets and Phantom | Works | KEEP | - | Not checked on a real phone | Ready |
| Sign-in | Works | FIX | Fits small phones in Russian, French and Spanish; logo visible on phones | Needs the database | Blocked by BUG-022 |
| Dashboard | Works | REFACTOR | Project card, announcements, market settings | - | Ready |
| Analytics | Works | KEEP | Display currency | - | Ready |
| Trust Score | Works | KEEP | - | A description, not advice | Ready |
| Launch Simulator | Works | KEEP | - | Estimates | Ready |
| Admin | Works | REFACTOR | Content tab, support role, sign-in within 12 h for changes | No second factor (section 6) | Ready |
| API | 173 route files | KEEP | 8 new routes; 503 with a clear code while the database is away | - | Ready |
| Database | Never slept | FIX | BUG-022 | 6 h history on the free plan | **Down in production** |
| Rate limiting | In place | KEEP | - | No Cloudflare WAF rules | Ready |
| Background jobs | Every minute | REFACTOR | Short slots every 30 min, sooner when there is work | Alerts can be up to 30 min late | Ready |
| Community | Links only | REBUILD | Own page, official links, announcements | Discussion group link missing | Ready |
| Token page (`/ozrn`) | One simple page | REPLACE | Token Hub at `/ozran` | No token exists | Pre-launch mode |
| Roadmap | 7 statuses | REFACTOR | Categories, history, releases | Status changes are code-reviewed | Ready |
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
- **"Two-factor where supported":** not built. Admins sign in with a wallet signature, which is not a password that can be
  leaked. Every admin change now needs a sign-in from the last 12 hours. A hardware wallet for the admin is the stronger
  step and is the owner's action.
- **Smart contracts:** not changed, so not reviewed again here. Last run: 92 Rust tests passed; Devnet evidence passed. Open:
  no independent audit (H-4), one upgrade key (H-3).
- Still open: one admin browser wallet (H-2), inline scripts in the CSP (M-5), no WAF rate rules (M-6).

## 7. Test results

@@TESTS@@

**Phantom and wallets:** tested with a simulated Wallet Standard wallet and real signature checks. A real Phantom on a real
phone was **not** tested.

**Browsers:** Chromium (desktop and phone size) on this branch. Firefox and WebKit run in CI only when the production branch
is pushed; their last full pass was on `03a8fbf`. **They have not run on this branch.**

**Backup and recovery:** the nightly backup and its restore test passed every day up to 2026-12-21 08:51 UTC. They fail since
the outage. On 2026-12-12 the owner restored production into a separate Neon branch, and it worked. An encrypted backup has
never been restored into Neon itself, only into a test database.

**Dependencies:** `npm audit`: 0 critical, 0 high, 7 moderate. The 7 come from `@solana/web3.js` 1.x, in code OZRAN does not
load.

## 8. Performance

@@PERF@@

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
| Firefox and WebKit run on this branch | Engineering, at deploy |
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

@@COMMITS@@

All changed files: `git diff --stat 03a8fbf..claude/master-overhaul`.

## 11. Remaining limits

- BUG-022's fix is proven by tests and a simulation, not in production. It is unknown whether idle Hyperdrive connections
  delay the database's sleep.
- The hub's after-launch mode was tested with simulated answers only.
- Price and wallet alerts can arrive up to 30 minutes late on the free database plan.
- Several third-party image hosts are blocked in the test environment, so those pictures were not seen.
