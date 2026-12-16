# Monitoring and incident response

| Signal | Where | Frequency |
|---|---|---|
| Liveness | `GET /api/health` (no database) | uptime workflow, every 15 min |
| Readiness | `GET /api/health?ready=1` (database `select 1`, RPC counters) | on demand, 60/min per IP |
| Dependencies | `GET /api/status` (RPC, storage, data providers), public `/status` page | cached 20 s |
| Platform checks | `/api/cron/monitor`: database, RPC latency per network, treasury, copy-trade failures, stuck job leases, error spikes, audit-chain integrity, emergency switches left on. Failures raise operator alerts (Admin → Alerts) | 5 min |
| Request tracing | `x-request-id` on every `/api/*` response; unhandled errors log one JSON line with the id and return it in the 500 body | every request |
| Logs | Cloudflare Workers observability (enabled in `wrangler.jsonc`), JSON lines from `logEvent` | live |
| Audit | hash-chained `AuditLog`; chain integrity shown on `/security` | continuous |
| Public incidents | `/security` incident history, managed in Admin → Incidents | when published |

Operator alerts by email and Telegram are built but need `RESEND_API_KEY` / `TELEGRAM_BOT_TOKEN` (owner).

Incident process (severity levels, roles, communication, post-mortem): [../INCIDENT_RESPONSE.md](../INCIDENT_RESPONSE.md). Emergency switches (`src/lib/ops/emergency.ts`) stop the server from building or relaying new actions; withdrawals and refunds are deliberately never switchable. Every change is audit-logged.

No paid APM or log-retention service is used, by cost choice; Cloudflare keeps recent Worker logs only.
