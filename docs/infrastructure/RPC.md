# Solana RPC configuration

## Endpoints

| Setting | Effect |
|---|---|
| `HELIUS_API_KEY` | If set, Helius is the configured endpoint for both networks |
| `SOLANA_RPC_DEVNET`, `SOLANA_RPC_MAINNET` | Configured endpoint when Helius is not set |
| neither | Public `api.devnet.solana.com` / `api.mainnet-beta.solana.com` (rate limited; not for production traffic) |

Keys stay on the server. Browsers reach RPC through `/api/rpc/{network}`, which allows only listed methods and rate-limits sends (30 per minute per IP).

## Server client behaviour (`src/lib/server/rpc.ts`)

| Case | Behaviour |
|---|---|
| Read fails (network error, timeout 10 s, HTTP 429, 5xx, not JSON) | Retry once after 125–375 ms, then the public endpoint (2 attempts, backoff with jitter) |
| JSON-RPC error | Returned as `RPC_ERROR` at once (the node answered) |
| 5 failures in a row on an endpoint | Circuit opens for 30 s: that endpoint is skipped unless all are open |
| `sendTransaction`, `requestAirdrop` | **One attempt, configured endpoint only.** No retry, no switch, so the same transaction is never submitted twice by OZRAN. Callers confirm by signature status on chain |
| Monitoring | `rpcStats()` per endpoint: ok, fail, average latency, circuit state, last error. Labels only (`primary`, `public`), never URLs. Shown in `/api/health?ready=1` (per instance) |

Verified by `tests/unit/rpc-failover.test.ts` and `tests/unit/rpc-errors.test.ts`. Not exercised against a real provider outage.

## Consumption
- Market and scanner reads are cached (`cached()`), most for 15–60 s; public chain data shared per data centre through the Cache API.
- No websockets: polling with caching, by cost choice.
- Paid RPC is **not** bought without the owner's approval. Recommendation in COSTS.md.
