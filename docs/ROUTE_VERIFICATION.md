# Route inventory and page check

Date: 2026-12-23. Branch `claude/master-overhaul`, local production build, local database. **Not a check of the live site.**

## Result

- 101 routes, 312 page loads, in four settings: desktop, phone and tablet; English, Persian and French; signed in and
  signed out.
- No script error, no sideways scroll, no wrong status, no missing translation on any page.
- This is the last run, after section 13 of `MASTER_REPORT.md`. Earlier runs covered 93 routes, with the same result.
- 516 internal links followed; all lead to a page. The Google sign-in link leads to a "not configured" message here, because
  this test machine has no Google keys.
- Sideways scroll was also checked at 360 px in French, Russian and Spanish: 180 loads. The one page that failed, sign-in,
  is fixed and has a test.
- `/ozrn` redirects to `/ozran`. Unknown addresses show the translated 404 page (e2e).

"OK" means: status 200, a main heading, no script error, no failed request to our own server, and no sideways scroll.
"Not found, as expected" means the record does not exist or is private, and the page says so. The test token in `/app/tokens/[id]` does not exist on Devnet, so its on-chain card says so.

## What this check does not cover

- Every button. Buttons and forms are covered by the 347 e2e tests for the main flows, not one by one on every page.
- Real wallets, real phones, and pages full of real data.

## Navigation (required list, prompt section 37)

| Required entry | Where |
|---|---|
| Dashboard | `/app` |
| Explore Tokens | `/app/market` |
| Launchpad | `/app/launchpad` |
| Token Creator, Token Management | `/app/create`, `/app/tokens` |
| Trade | `/app/trade` |
| OZRAN Token | `/ozran` |
| Analytics, Community, Roadmap, Documentation, Support | `/app/analytics`, `/community`, `/roadmap`, `/docs`, `/app/support` |
| User profile, wallet, notifications | `/app/profile`, the wallet button, `/app/notifications` |
| Transaction history | `/app/transactions`, `/app/trade/history` |
| Trading, account, security, language and theme settings | `/app/settings` |
| Admin: dashboard, users, roles, projects, treasury, support | `/app/admin`, tabs overview, users, roles, projects, revenue, support |
| Admin: announcements, community links, token page news | `/app/admin?tab=content` |
| Admin: monitoring, audit log, configuration | tabs ops, errors, incidents, audit, fees |
| Admin: roadmap | By design a reviewed commit, not a form (`MASTER_STATUS.md`) |

Admin pages need the matching permission; the server checks it on every request (database and e2e tests).

## Routes

### Public pages

| Route | Heading | Desktop, English, signed in | Phone, Persian, signed in | Phone, French, signed out | Tablet, English, signed out |
|---|---|---|---|---|---|
| `/` | BUILD. LAUNCH. ANALYZE. MANAGE. | OK | OK | OK | OK |
| `/about` | About OZRAN | OK | OK | OK | OK |
| `/auth` | Welcome to OZRAN | OK | OK | OK | OK |
| `/auth/phantom` | This sign-in has expired or was finished in a different brow | OK | OK | OK | OK |
| `/community` | Follow OZRAN where it really is | OK | OK | OK | OK |
| `/contact` | Contact | OK | OK | OK | OK |
| `/docs` | Documentation | OK | OK | OK | OK |
| `/docs/api` | API | OK | - | - | - |
| `/docs/fees` | Fees explained | OK | - | - | - |
| `/docs/getting-started` | Getting started | OK | - | - | - |
| `/docs/launch-intelligence` | Launch Intelligence | OK | - | - | - |
| `/docs/launchpad` | Launchpad | OK | - | - | - |
| `/docs/market` | Market data | OK | - | - | - |
| `/docs/phantom` | Connecting Phantom | OK | - | - | - |
| `/docs/portfolio` | Portfolio | OK | - | - | - |
| `/docs/scanner` | Token and wallet scanner | OK | - | - | - |
| `/docs/token-creator` | Token Creator | OK | - | - | - |
| `/docs/token-management` | Managing your token | OK | - | - | - |
| `/docs/trading` | Trading | OK | - | - | - |
| `/docs/vaults` | Vaults | OK | - | - | - |
| `/docs/wallets-security` | Wallets and security | OK | - | - | - |
| `/faq` | Frequently asked questions | OK | OK | OK | OK |
| `/fees` | Platform fees | OK | OK | OK | OK |
| `/legal/acceptable-use` | Acceptable Use Policy | OK | - | OK | - |
| `/legal/cookies` | Cookies and Local Storage | OK | - | OK | - |
| `/legal/launchpad` | Launchpad Project Terms | OK | - | OK | - |
| `/legal/privacy` | Privacy Policy | OK | - | OK | - |
| `/legal/risk` | Risk Disclosure | OK | - | OK | - |
| `/legal/terms` | Terms of Service | OK | - | OK | - |
| `/ozran` | OZRANBeyond a Token | OK | OK | OK | OK |
| `/roadmap` | Roadmap | OK | OK | OK | OK |
| `/security` | Security Center | OK | OK | OK | OK |
| `/status` | Network status | OK | OK | OK | OK |
| `/transparency` | Transparency | OK | OK | OK | OK |

### Application

| Route | Heading | Desktop, English, signed in | Phone, Persian, signed in | Phone, French, signed out | Tablet, English, signed out |
|---|---|---|---|---|---|
| `/app` | Welcome back | OK | OK | OK | OK |
| `/app/admin` | Admin Control Center | OK | OK | OK | OK |
| `/app/analytics` | Analytics | OK | OK | OK | OK |
| `/app/create` | Create a token | OK | OK | OK | OK |
| `/app/creator` | Creator Studio | OK | OK | OK | OK |
| `/app/developer` | Developer | OK | OK | OK | OK |
| `/app/governance` | Community polls | OK | OK | OK | OK |
| `/app/launchpad` | Launchpad | OK | OK | OK | OK |
| `/app/launchpad/[id]` | Crawl project | OK | OK | **no heading, error** | **no heading, error** |
| `/app/launchpad/[id]/edit` | Edit project | OK | OK | OK | OK |
| `/app/launchpad/creators/[address]` | Creator profile | OK | OK | OK | OK |
| `/app/launchpad/curves` | Bonding curves | OK | OK | OK | OK |
| `/app/launchpad/curves/[address]` | Bonding curve | OK | OK | OK | OK |
| `/app/launchpad/curves/new` | Launch on a bonding curve | OK | OK | OK | OK |
| `/app/launchpad/liquidity` | Liquidity | OK | OK | OK | OK |
| `/app/launchpad/locks` | Token locks and vesting | OK | OK | OK | OK |
| `/app/launchpad/mine` | My projects | OK | OK | OK | OK |
| `/app/launchpad/new` | Submit a project | OK | OK | OK | OK |
| `/app/launchpad/unlocks` | Unlock tracker | OK | OK | OK | OK |
| `/app/launchpad/verify` | Verify any sale | OK | OK | OK | OK |
| `/app/market` | Market Data | OK | OK | OK | OK |
| `/app/market/[address]` | Jupiter | OK | OK | OK | OK |
| `/app/notifications` | Notifications | OK | OK | OK | OK |
| `/app/portfolio` | Portfolio | OK | OK | OK | OK |
| `/app/profile` | Profile | OK | OK | OK | OK |
| `/app/receipts` | Receipts | OK | OK | OK | OK |
| `/app/receipts/[id]` | Receipt | OK | OK | OK | OK |
| `/app/referrals` | Referrals | OK | OK | OK | OK |
| `/app/scanner/token` | Token Scanner | OK | OK | OK | OK |
| `/app/scanner/wallet` | Wallet Scanner | OK | OK | OK | OK |
| `/app/settings` | Settings | OK | OK | OK | OK |
| `/app/simulator` | Launch simulator | OK | OK | OK | OK |
| `/app/support` | Support | OK | OK | OK | OK |
| `/app/tokens` | My tokens | OK | OK | OK | OK |
| `/app/tokens/(unknown id)` |  | **no heading, error** | **no heading, error** | OK | OK |
| `/app/tokens/[id]` | CRCrawl token CRWL | **error** | **error** | OK | OK |
| `/app/trade` | Trade | OK | OK | OK | OK |
| `/app/trade/copy` | Copy trading | OK | OK | OK | OK |
| `/app/trade/dca` | Recurring buy (DCA) | OK | OK | OK | OK |
| `/app/trade/history` | Trade history | OK | OK | OK | OK |
| `/app/trade/limit` | Limit orders | OK | OK | OK | OK |
| `/app/transactions` | Transaction Center | OK | OK | OK | OK |
| `/app/trust` | OZRAN Trust Score | OK | OK | OK | OK |
| `/app/trust/[address]` | Trust Score report | OK | OK | OK | OK |
| `/app/vaults` | Vaults | OK | OK | OK | OK |
| `/app/vaults/(unknown id)` |  | **no heading, error** | **no heading, error** | OK | OK |
| `/app/vaults/[id]` | Crawl vault | OK | OK | OK | OK |
| `/app/watchlists` | Watchlists | OK | OK | OK | OK |

### Admin tabs (test user with every admin permission)

| Route | Heading | Desktop, English, signed in | Phone, Persian, signed in | Phone, French, signed out | Tablet, English, signed out |
|---|---|---|---|---|---|
| `/app/admin?tab=audit` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=config` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=content` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=copyBlocks` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=errors` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=fees` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=incidents` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=ops` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=overview` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=projects` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=reports` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=revenue` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=roadmap` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=roles` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=security` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=signals` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=support` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=tokenHub` | Admin Control Center | OK | OK | - | - |
| `/app/admin?tab=users` | Admin Control Center | OK | OK | - | - |
