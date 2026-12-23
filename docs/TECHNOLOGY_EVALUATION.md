# Technology and font evaluation (2026-12-23)

Rule used: keep what works and is measured; change only for a clear benefit.

## 1. Solana and Web3

| Technology | In OZRAN today | Decision | Reason |
|---|---|---|---|
| Wallet Standard | Used through `@solana/wallet-adapter` | KEEP | Phantom, Solflare, Backpack and others are found without an adapter for each |
| Versioned transactions | Used for swaps, limit orders, DCA, the vault and copy-trading executors | KEEP | Jupiter routes need them |
| Legacy transactions | Used for transactions built on our side (token creation, launchpad, curves) | KEEP | They fit in one transaction, and wallets add their own priority fee to them |
| Address lookup tables | Read when a route uses them; checked before signing (`verify-server-tx.ts`) | KEEP | Own tables would cost rent and bring nothing at today's size |
| Priority fees | Swaps: chosen by Jupiter, at most 0.001 SOL in automatic mode, shown to the user. Executors: a fixed price with a compute limit | KEEP, review before Mainnet | A live estimate for the executors is only useful with real Mainnet congestion |
| Compute limits | Set on token creation, pool, curve migration and executor transactions | KEEP | |
| Simulation before signing | On all wallet and executor paths | KEEP | A failing transaction is not sent to the wallet |
| RPC failover | Retry, circuit breaker, public fallback for reads; one attempt for sends | KEEP | Unit tested; not tested in a real provider outage |
| WebSockets | Not used | DEFER | Polling with a shared cache costs less, and Workers Free has no cheap place for long connections. Review with real traffic |
| Jupiter | Quotes, swap, limit orders, DCA | KEEP | Free tier sometimes answers 429 (BUG-019); a paid key is the owner's decision |
| Token-2022 | Token Creator, scanner, Trust Score, hub checks | KEEP | |
| Metaplex metadata | Own small decoder and instruction builder | KEEP | Avoids a large dependency; covered by tests |
| Indexing | Own indexer for the launchpad and curves; third-party APIs for the market | KEEP | A general indexer needs a paid service |
| Notifications | In the app, web push, email code | KEEP | Email needs a domain (owner) |
| Analytics | Own aggregates plus read-only Cloudflare logs | KEEP | No tracking of visitors |
| `@solana/web3.js` 1.x | 1.99.0 | DEFER the move to 3.x | A breaking rewrite of every transaction path. It would remove the remaining moderate npm advisories, which concern code OZRAN does not load. Do it as its own project before Mainnet or soon after |

## 2. Platform

| Technology | Decision | Reason |
|---|---|---|
| Next.js App Router on Cloudflare Workers | KEEP | Works; the 10 ms CPU limit of the free plan is a plan limit, not a framework fault (BUG-002) |
| Postgres on Neon, Prisma | KEEP, with the sleep fix | The outage came from our jobs keeping it awake (BUG-022) |
| next-intl | KEEP | Seven languages, checked by a script on every run |
| lightweight-charts | KEEP | Small, handles touch, no licence cost |
| Workers KV | ADDED | One flag that lets jobs run without waking the database; free tier |

## 3. Fonts

Need: one clear family for each writing system, free for the web, small on phones.

| Font | Writing | Licence | Size, Arabic part | Result |
|---|---|---|---|---|
| Vazirmatn (variable) | Persian | OFL | 46 KB, all weights in one file | **CHOSEN for Persian** |
| Estedad (variable) | Persian | OFL | 57 KB | Good, but larger, with no clear gain |
| Peyda | Persian | Not on Google Fonts; the web licence was not clear | not measured | Rejected |
| IBM Plex Sans Arabic | Arabic | OFL | one file for each weight | **KEEP for Arabic** |
| Inter, Space Grotesk, JetBrains Mono | Latin; Inter also Cyrillic | OFL | - | KEEP |

What changed: Persian has its own font instead of sharing the Arabic one. Before, every page asked for 9 font files (about
280 KB) early, in any language; now only the Latin files are requested early, and the Arabic-script files load only on
Persian and Arabic pages. Numbers: `MASTER_REPORT.md`, "Performance".

Sizes were measured on the files served by Google Fonts on 2026-12-23. The site serves its own copies, so no visitor
request goes to Google.
