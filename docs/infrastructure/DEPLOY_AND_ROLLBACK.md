# Deployment and rollback

## Pipeline (`.github/workflows/deploy-cloudflare.yml`, every push to the deploy branch)
1. `npm ci`
2. Checks: TypeScript, ESLint, translation completeness, unit and integration tests (the runner's own PostgreSQL, no image download). **A failure stops the deploy.**
3. `prisma migrate deploy` on production (only if `PRODUCTION_DATABASE_URL` is set), before the new code.
4. OpenNext build, `wrangler deploy` with `NEXT_PUBLIC_BUILD_SHA` = commit.
5. Optional Worker secrets synced from GitHub secrets; Hyperdrive query caching kept off.

In parallel: browser matrix (full e2e in Firefox and WebKit) and security scans on push and weekly: secret scan of tracked files, `npm audit` (fails on high/critical), `cargo audit` (see `../SUPPLY_CHAIN.md`).

## Check after a deploy
```
curl -s https://ozran.nova-eb45ca.workers.dev/api/health
```
`build` must equal the first 12 characters of the commit; `mainnetEnabled` must be `false`. Then `?ready=1` must return 200.

## Rollback

| What | How |
|---|---|
| App | Cloudflare dashboard → Workers → ozran → Deployments → previous version → Rollback; or `npx wrangler rollback` with the deploy token. Instant; no rebuild |
| Schema | Migrations are additive, so the previous app version runs on the newer schema. Undo a migration only with its documented SQL and a backup first |
| Programs (Devnet) | Redeploy the previous verified build from `verifiable-build.yml` |
| Programs (Mainnet) | Not deployed. Any Mainnet upgrade needs the owner and the Squads 2-of-3 multisig |

**Not tested yet:** a production rollback has not been rehearsed, because it changes the live site. Recommended: rehearse once with the owner present (roll back to the previous version, check `/api/health` shows the older `build`, roll forward).

## Rules
- No Mainnet deploys or switches without explicit owner approval.
- Do not merge to production branches or publish a final release without approval.
