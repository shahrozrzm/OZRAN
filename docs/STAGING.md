# Staging

A second copy of the site to try a branch on real Cloudflare and a real database before production.

**State on 2026-12-23: prepared, not created.** The configuration, the guards and their tests are in the repository. No staging Worker or database exists, and the workflow has never run. Creating them needs the owner's accounts.

## The three environments

| | Local | Staging | Production |
|---|---|---|---|
| Worker | none (`npm run dev`, `next start`, `wrangler dev`) | `ozran-staging` | `ozran` |
| Database | local PostgreSQL | its own Neon project | production Neon project |
| Network | Devnet (Mainnet screens can be switched on to test them) | Devnet, Mainnet always off | Devnet; Mainnet only by the owner's variable |
| Scheduled jobs | none | none | 4 Cron Triggers |
| Deploy | — | by hand: Actions → Deploy staging | push to `claude/ozran-build`, with the owner's approval |
| Search engines | — | hidden (`robots.txt`), labelled "STAGING" on every page | public pages visible |

## What the owner creates, once

1. A **separate Neon project** for staging. Not a branch of the production project: a branch would hold a copy of user data and use the same monthly allowance.
2. A **Hyperdrive configuration** for it: Cloudflare dashboard → Storage & Databases → Hyperdrive → Create.
3. In GitHub → Settings → Environments, an environment named `staging` with:
   - variables `STAGING_URL` (for example `https://ozran-staging.<account>.workers.dev`, no slash at the end) and `STAGING_HYPERDRIVE_ID`;
   - secrets `STAGING_DATABASE_URL` (the direct, non-pooler address) and `STAGING_SESSION_SECRET` (at least 32 random characters, different from production).

GitHub shows a manual workflow only after its file is on the default branch, so "Deploy staging" appears after the next production deploy.

## Guards

`scripts/staging-config.mjs` runs before anything else and stops the workflow when:
- the Hyperdrive id or the site address is the production one;
- `STAGING_DATABASE_URL` is the production database, also through the pooler or another user;
- a value is missing or malformed.

Mainnet is written as `false` whatever the production variable says. Tests: `tests/unit/staging-config.test.ts`.

## Limits

- Staging shares the Cloudflare account, so its requests count towards the same daily allowance of the Free plan. Do not run load tests on it.
- Scheduled jobs do not run there (the Free plan allows 5 Cron Triggers per account and production uses 4). Test them locally with `wrangler dev --test-scheduled`.
- Provider keys (Helius, Jupiter, e-mail, Telegram) are not copied: those features run with public limits or stay off.
