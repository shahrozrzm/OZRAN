# Performance report — 2026-12-12

Measured on a local production build (`next build` + `next start`, same machine as the tests), not on Cloudflare. Cloudflare adds network latency and runs the database through Hyperdrive; these numbers show the app's own cost and where nothing is wasteful. Goal of the task: find slow paths, N+1 queries, wasteful RPC use and polling, while keeping running costs low.

## Measurements

### Pages (local, warm)

| Page | Status | Time | HTML | HTML gzip |
|---|---|---|---|---|
| `/` | 200 | 6 ms | 224 KB | 48 KB |
| `/app` | 200 | 9 ms | 257 KB | — |
| `/app/launchpad` | 200 | 10 ms | 255 KB | 72 KB |
| `/app/launchpad/curves` | 200 | 5 ms | 250 KB | — |
| `/app/market` | 200 | 12 ms | 241 KB | — |
| `/app/trade` | 200 | 9 ms | 245 KB | — |
| `/fa/app/launchpad` | 200 | 5 ms | 340 KB | 82 KB |

The Persian page is larger because its messages are longer in UTF-8. The pages are prerendered (470 static pages in the build).

### API (local, warm, local Postgres)

| Endpoint | Time |
|---|---|
| `/api/launchpad/curves` | 18 ms |
| `/api/projects` | 15 ms |
| `/api/openapi.json` (75 KB) | 15 ms |
| `/api/status` (checks RPC) | 167 ms — dominated by the Solana RPC call |

The 1,214-request probe (`SECURITY_AUDIT_REPORT.md`) did not record per-request times; none of its requests hit its 30 s timeout, and the only errors were the two 502s fixed as B-3. Per-endpoint timing under load was not measured.

### JavaScript bundle

| Measure | Value |
|---|---|
| All client chunks (raw) | 4.7 MB (split per route; a page loads only its own) |
| Largest chunk, gzip | 99 KB (wallet adapters / web3.js) |
| Next two largest, gzip | 74 KB, 68 KB |

## Review results

| Area | Finding | Action |
|---|---|---|
| Client polling | All pollers are paused while the tab is hidden or unused for 15 minutes; intervals are 10 s (live trade/curve views) to 120 s (overview data) | None needed |
| RPC use | Server reads go to fixed RPC endpoints with short-lived caches; the client fetches balances only for the connected wallet and the open token | None needed |
| N+1 queries | Loops that query per item are bounded (page sizes ≤ 50, cron batches capped) | None needed |
| Cron | Every job runs each 30 minutes, and at `*/5` or every minute only while there is work (`DATABASE_SLEEP.md`) | None needed |
| Async errors | API errors go through `fail()`; there are no unhandled promise rejections in the logs of the test runs | None needed |
| Hyperdrive caching | Disabled on every deploy (M-1, done earlier) so security reads are fresh | Holds |

## Bottlenecks and risks

| Item | Severity | Note |
|---|---|---|
| Largest chunk 99 KB gzip | Low | Wallet libraries. Correction (2026-12-23): they were loaded on every page; since that date only in the app and at sign-in, or when a wallet button is used (last section). A future move to web3.js 2.x would shrink it, but is a breaking change (see S-5) |
| External APIs (Jupiter, CoinGecko, GeckoTerminal, DexScreener) | Low | Their latency and rate limits drive market pages; responses are cached and failures shown as "unavailable", never as fake prices |
| Production timings | Not measured here | Measure on Cloudflare with real traffic; Cloudflare analytics is the cheapest source |

No performance change was required in this task.

## Update 2026-12-23: size of public pages

Measured and limited by `tests/e2e/page-weight.spec.ts`: all scripts a public page downloads until the network is quiet,
uncompressed. Links preload nothing until the visitor points at them (next section).

| Page | Size | Limit |
|---|---|---|
| `/about` | 943 KB | 1,200 KB |
| `/docs` | 917 KB | 1,200 KB |
| `/` | 1,021 KB | 1,200 KB |
| `/ozran` | 985 KB | 1,200 KB |

The same test fails when a public page downloads the Solana library or asks for a session. Before and after:
`MASTER_REPORT.md` section 14.

## Update 2026-12-23: requests per page view (branch `claude/lighter-pages`, not deployed)

Next.js preloads every link on the screen. Each preload is one request to the Worker and uses its CPU allowance (BUG-002).
`src/i18n/link.tsx` now preloads only on hover, touch or focus, on every page. Requests to the server for one visit, static
files not counted, local production build:

| Page | Phone before | Phone now | Desktop before | Desktop now |
|---|---|---|---|---|
| `/` | 9 | 5 | 23 | 5 |
| `/ozran` | 8 | 4 | 22 | 4 |
| `/app` | 34 | 12 | 45 | 12 |
| `/app/trade` | 22 | 5 | 42 | 8 |
| `/app/market` | 22 | 5 | 36 | 5 |
| `/app/launchpad` | 26 | 5 | 40 | 5 |
| `/app/portfolio` | 19 | 3 | 28 | 3 |
| `/app/settings` | 17 | 3 | 26 | 3 |

**Cost:** the first click on a link waits for the page. Median from click to heading, with 150 ms added to every request:

| Click | Before | Now |
|---|---|---|
| Desktop, `/app` to `/app/trade` | 93 ms | 503 ms |
| Desktop, `/` to `/about` | 38 ms | 254 ms |
| Phone, `/app` to `/app/trade` | 201 ms | 611 ms |
| Phone, `/app` to `/app/market` | 200 ms | 522 ms |

The progress line at the top of the page shows that the click was received (not when animations are off).
**Not measured:** the effect on error 1102 in production. `tests/e2e/page-weight.spec.ts` fails when a page preloads another
one without interest.
