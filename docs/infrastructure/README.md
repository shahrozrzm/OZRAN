# Infrastructure documentation

Mission phase 22.12. Each file states what exists, how it was verified and what is not verified. Updated 2026-12-16.

| # | Document | File |
|---|---|---|
| 1 | Infrastructure Architecture Document | [ARCHITECTURE.md](ARCHITECTURE.md) |
| 2 | Service Dependency Map | [DEPENDENCY_MAP.md](DEPENDENCY_MAP.md) |
| 3 | Environment Configuration Guide | [ENVIRONMENTS.md](ENVIRONMENTS.md) (variables: [../ENVIRONMENT.md](../ENVIRONMENT.md)) |
| 4 | Database Operations Guide | [DATABASE.md](DATABASE.md) |
| 5 | RPC Configuration Guide | [RPC.md](RPC.md) |
| 6 | Deployment and Rollback Guide | [DEPLOY_AND_ROLLBACK.md](DEPLOY_AND_ROLLBACK.md) |
| 7 | Backup and Recovery Guide | [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) |
| 8 | Monitoring and Incident Response Guide | [MONITORING.md](MONITORING.md) (process: [../INCIDENT_RESPONSE.md](../INCIDENT_RESPONSE.md)) |
| 9 | Capacity and Performance Report | [CAPACITY.md](CAPACITY.md) |
| 10 | Infrastructure Cost Report | [COSTS.md](COSTS.md) |

## Acceptance criteria (22.13), honestly

| Criterion | State |
|---|---|
| Architecture is documented | Done (this folder) |
| Critical services have health checks | Done: `/api/health` (liveness), `?ready=1` (database), `/api/status` (dependencies), uptime workflow every 15 min |
| Database performance has been measured | Partly: query plans and timings on the local database only. Production (Neon) not measured under load |
| Caching behaviour has been tested | Done: unit tests for the cache layer; incident list cache seen in e2e |
| RPC failure handling has been tested | Done in unit tests (retry, failover, circuit breaker, no duplicate send). Not exercised against a real provider outage |
| Background jobs are recoverable | Done: leases expire, webhook deliveries are claimed and retried; integration tests |
| Deployment rollback has been tested | **Not done.** The procedure is documented; running it touches production and needs the owner's go-ahead |
| Security controls have been verified | Automated: tests, weekly scans, CSP; no external audit |
| Capacity tests have actual results | Partly: local single-process results in CAPACITY.md. No test against Cloudflare or Neon (needs approval) |
| Costs and limitations are documented | Done: COSTS.md |
