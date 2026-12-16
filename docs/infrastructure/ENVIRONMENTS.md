# Environments

| Environment | Where | Database | Network default | Mainnet | Purpose |
|---|---|---|---|---|---|
| Local development | `npm run dev` | local Postgres (`postgresql://…@localhost/ozran`) | devnet | as set in local `.env` | Development, tests |
| CI | GitHub Actions | Postgres service container | devnet | off | Deploy job: types, lint, translations, unit and integration tests. Browser matrix: full e2e in Firefox and WebKit |
| Devnet evidence | `devnet-evidence.yml` | none | devnet | — | Real Devnet transactions with a funded test key (`DEVNET_SECRET`) |
| Production | Cloudflare Worker `ozran` | Neon via Hyperdrive | devnet | **off** (`NEXT_PUBLIC_ENABLE_MAINNET=false` in `wrangler.jsonc`) | Public site |

There is no separate staging Worker. Every push is checked (types, lint, translations, unit and integration tests) before the deploy job builds; the browser matrix runs in parallel and does not block the deploy. Chromium e2e runs locally before each push in this mission. A staging Worker on the free plan is possible (`wrangler deploy --env staging` with its own database branch) and is the recommended next step before Mainnet.

Rules:
- Secrets live only in GitHub Actions secrets and Worker secrets; never in the repository, logs or the browser. Public values are the `NEXT_PUBLIC_*` variables only.
- `SESSION_SECRET` derives the cron key and webhook secrets; rotating it signs everyone out and changes webhook secrets (see `../DEVELOPER_API.md`).
- Mainnet switches (`NEXT_PUBLIC_ENABLE_MAINNET`, `NEXT_PUBLIC_LAUNCHPAD_MAINNET`) change only with the owner's approval.

All variables and their meaning: [../ENVIRONMENT.md](../ENVIRONMENT.md).
