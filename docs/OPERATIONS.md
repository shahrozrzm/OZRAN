# Operations: infrastructure, backups, monitoring, incident response

Checked at commit `da0e780` (2026-12-10). Facts come from the read-only production diagnostics run
[48525218043](https://github.com/shahrozrzm/OZRAN/actions/runs/48525218043) and the repository config. Items marked
⬜ are not done and not verified.

## 1. Infrastructure

| Part | Today | Status |
|---|---|---|
| Hosting | Cloudflare Workers (OpenNext), `ozran.nova-eb45ca.workers.dev`, crons `*/5 * * * *` and `* * * * *` | ✅ |
| Domain + HTTPS | `workers.dev` certificate only | ⬜ own domain |
| Database | Neon Postgres (us-east-1) via Hyperdrive `ozran-db`; all migrations applied (incl. `rate_limit_bucket`) | ✅ |
| Hyperdrive query cache | **Off**: enforced by the deploy workflow on every deploy (owner-approved 2026-12-10) | ✅ |
| Migrations | Applied by the deploy workflow (`prisma migrate deploy`) before each deploy | ✅ |
| RPC | Helius (key set) for both networks; public RPC fallback only if the key is removed | ✅; ⬜ paid plan before real traffic |
| Rate limiting | App-level shared limiter in Postgres (live) | ✅; ⬜ Cloudflare WAF rule |
| Image storage | `STORAGE_DRIVER=db` (Postgres) | ✅ tested against Postgres; S3/R2 not tested |
| Secrets | GitHub secrets → Worker secrets; names printed, never values | ✅ |
| Devnet/Mainnet separation | One deployment, per-request network, server gates | ✅ see `docs/ENVIRONMENT.md` |

## 2. Monitoring and alerting

- **Built in, but inactive:** the first occurrence of each server error is emailed to `ADMIN_EMAILS` (`src/lib/server/errors.ts`). This needs `RESEND_API_KEY`, `EMAIL_FROM` and `ADMIN_EMAILS`, and **none is set**.
- **Health endpoint:** `/api/status` reports the database, RPC and market providers.
- **Uptime monitor (live since 2026-12-10):** the workflow `.github/workflows/uptime-monitor.yml` runs every 15 minutes, using `scripts/uptime-check.mjs` (GET requests only, no secrets).
  - **A run fails when:**
    - the home page or trade page does not return 200;
    - the database, storage or either RPC is down;
    - the live swap-fee treasury differs from `PLATFORM_FEE_TREASURY`.
  - Before failing, it re-checks once after 60 s to rule out a short blip.
  - **Warnings only:** an outage at a market-data provider, or a Mainnet treasury below the rent-exempt minimum.
  - GitHub emails failed scheduled runs. Check GitHub → Settings → Notifications → Actions.
- **To do (owner):**
  1. Optional: a second, external pinger (phone alerts) on `/api/status`.
  2. Watch errors in Cloudflare dashboard → Workers → ozran → Logs / Observability.
  3. Set up Resend once a domain exists.
  4. Watch the treasury balance on the admin Revenue tab.

## 3. Backups and restore

- **What Neon offers:**
  - point-in-time restore (PITR);
  - branches that can be created from any point inside the plan's history window.
  - The free plan keeps a short window; paid plans keep longer. **The current plan's window has not been verified.**
- **What needs backing up:**
  - users, sessions, fees and receipts, projects and uploads (images are in the database because `STORAGE_DRIVER=db`);
  - on-chain state needs no backup.
- **Restore rehearsal (owner; do once, then every 3 months):**
  1. In the Neon console, create a branch from about 1 hour ago.
  2. Copy that branch's connection string. **Do not point production at it.**
  3. Check that the row counts look right: users, PlatformFee, FeeReceipt.
  4. Record the date and how long it took in `docs/EVIDENCE.md`, then delete the branch.
- **Real restore:**
  1. Restore or reset the main branch to a point in time in Neon.
  2. If the host changed, update the Hyperdrive origin.
  3. Redeploy.
  4. Lost data after that point can be rebuilt only from chain transactions. Fee receipts can be re-created with `/api/trade/record` and the token-creation verify route.
- **Extra off-site copy (recommended):** a weekly `pg_dump` to storage the owner controls. Not set up.

## 4. Incident response

| Situation | First action (minutes) | Then |
|---|---|---|
| Site bug harming users on Mainnet | Set the GitHub variable `ENABLE_MAINNET` = `false` and re-run "Deploy to Cloudflare" (Mainnet trading stops; about 5 min) | Fix, test on Devnet, re-enable |
| Admin wallet compromised | Remove it from the `ADMIN_WALLETS` secret and redeploy. Revoke its sessions (Admin → Users) | Check the fee audit log (Admin → Fees → history) and reset treasuries |
| Fee treasury key compromised | Set `PLATFORM_FEE_TREASURY` to a new address. Update every fee row | Move remaining funds |
| Database credential leak | Rotate the Neon password. Update Hyperdrive and `PRODUCTION_DATABASE_URL` | Revoke all sessions (`UPDATE "Session" SET "revokedAt" = now()`) |
| Google/Helius/VAPID key leak | Rotate at the provider. Update the GitHub secret and redeploy | — |
| Launchpad issue (Devnet today) | Guardian `set_paused` | Programs can only be upgraded by the upgrade authority (Squads after migration) |
| Trading vault issue (Devnet) | Config admin `admin_set_paused_all`; `admin_revoke` for one vault | Users can always `withdraw` |
| Spam or flood | Cloudflare WAF rule / "Under attack" mode | Tighten the app limits |

Keep a short incident log: time, what happened, what you did, and the follow-up. Tell users through the site banner
or social channels if funds may be affected.
