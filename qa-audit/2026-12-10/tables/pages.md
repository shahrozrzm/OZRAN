| # | Route | Runs (locale/viewport/auth) | Result | HTTP | Worst load→idle (dev server) | h1 (en desktop) | Issues |
|---|---|---|---|---|---|---|---|
| P-01 | `/` | 9 | PASS | 200 | 2358 ms | BUILD. LAUNCH. ANALYZE. MANAGE.  | — |
| P-02 | `/about` | 9 | PASS | 200 | 1198 ms | About OZRAN | — |
| P-03 | `/app` | 9 | PASS | 200 | 2226 ms | Welcome back | — |
| P-04 | `/app/admin` | 9 | PASS | 200 | 1346 ms | Admin Control Center | — |
| P-05 | `/app/analytics` | 9 | FAIL | 200 | 1597 ms | Analytics | horizontal overflow 63px; horizontal overflow 76px |
| P-06 | `/app/create` | 9 | PASS | 200 | 1593 ms | Create a token | — |
| P-07 | `/app/launchpad` | 9 | PASS | 200 | 1646 ms | Launchpad | — |
| P-08 | `/app/launchpad/liquidity` | 9 | PASS | 200 | 2908 ms | Liquidity | — |
| P-09 | `/app/launchpad/mine` | 9 | PASS | 200 | 2680 ms | My projects | — |
| P-10 | `/app/launchpad/new` | 9 | PASS | 200 | 6959 ms | Submit a project | — |
| P-11 | `/app/launchpad/nonexistent-id` | 9 | PASS | 200 | 1710 ms | — | — |
| P-12 | `/app/launchpad/nonexistent-id/edit` | 9 | PASS | 200 | 2889 ms | Edit project | — |
| P-13 | `/app/market` | 9 | PASS | 200 | 2862 ms | Market Data | — |
| P-14 | `/app/market/So11111111111111111111111111111111111111112` | 9 | FAIL | 200 | 5609 ms | Wrapped SOL | horizontal overflow 128px; horizontal overflow 97px |
| P-15 | `/app/notifications` | 9 | PASS | 200 | 2378 ms | Notifications | — |
| P-16 | `/app/portfolio` | 9 | PASS | 200 | 1610 ms | Portfolio | — |
| P-17 | `/app/profile` | 9 | PASS | 200 | 1798 ms | Profile | — |
| P-18 | `/app/receipts` | 9 | PASS | 200 | 1346 ms | Receipts | — |
| P-19 | `/app/receipts/nonexistent-id` | 9 | PASS | 200 | 1467 ms | — | — |
| P-20 | `/app/scanner/token` | 9 | PASS | 200 | 1524 ms | Token Scanner | — |
| P-21 | `/app/scanner/wallet` | 9 | PASS | 200 | 1445 ms | Wallet Scanner | — |
| P-22 | `/app/settings` | 9 | PASS | 200 | 1627 ms | Settings | — |
| P-23 | `/app/tokens` | 9 | PASS | 200 | 1781 ms | My tokens | — |
| P-24 | `/app/tokens/nonexistent-id` | 9 | PASS | 200 | 2822 ms | — | — |
| P-25 | `/app/trade` | 9 | PASS | 200 | 1842 ms | Swap | — |
| P-26 | `/app/trade/copy` | 9 | PASS | 200 | 1796 ms | Copy trading | — |
| P-27 | `/app/trade/dca` | 9 | PASS | 200 | 1682 ms | Recurring buy (DCA) | — |
| P-28 | `/app/trade/history` | 9 | PASS | 200 | 2842 ms | Trade history | — |
| P-29 | `/app/trade/limit` | 9 | PASS | 200 | 1553 ms | Limit orders | — |
| P-30 | `/app/vaults` | 9 | PASS | 200 | 1506 ms | Vaults | — |
| P-31 | `/app/vaults/nonexistent-id` | 9 | PASS | 200 | 3548 ms | — | — |
| P-32 | `/app/watchlists` | 9 | PASS | 200 | 1499 ms | Watchlists | — |
| P-33 | `/auth` | 9 | PASS | 200 | 1234 ms | Welcome back | — |
| P-34 | `/auth/phantom` | 9 | PASS | 200 | 1797 ms | — | — |
| P-35 | `/contact` | 9 | PASS | 200 | 1411 ms | Contact | — |
| P-36 | `/docs` | 9 | PASS | 200 | 1501 ms | Documentation | — |
| P-37 | `/docs/getting-started` | 9 | PASS | 200 | 1372 ms | Getting started | — |
| P-38 | `/faq` | 9 | PASS | 200 | 1277 ms | Frequently asked questions | — |
| P-39 | `/fees` | 9 | PASS | 200 | 1317 ms | Platform fees | — |
| P-40 | `/legal/privacy` | 9 | FAIL | 200 | 1061 ms | Privacy Policy | horizontal overflow 5px |
| P-41 | `/legal/terms` | 9 | PASS | 200 | 1154 ms | Terms of Service | — |
| P-42 | `/no-such-page` | 9 | FAIL | 404 | 1186 ms | Page not found | console: Encountered a script tag while rendering React component. Scripts inside React c |
| P-43 | `/ozrn` | 9 | PASS | 200 | 1237 ms | $OZRN | — |
| P-44 | `/roadmap` | 9 | PASS | 200 | 1127 ms | Roadmap | — |
| P-45 | `/status` | 9 | PASS | 200 | 1623 ms | Network status | — |
| P-46 | `/transparency` | 9 | PASS | 200 | 1312 ms | Transparency | — |
