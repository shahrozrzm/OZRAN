# Operations: infrastructure, backups, monitoring, incident response

Checked at commit `da0e780` (2026-12-10). Facts come from the read-only production diagnostics run
[48525218043](https://github.com/shahrozrzm/OZRAN/actions/runs/48525218043) and the repository config. Items marked
⬜ are not done and not verified.

Related: `docs/SUPPLY_CHAIN.md` (dependency audits, secret scan, reconciliation, backups) and `docs/LAUNCH_ROADMAP.md`
(liquidity, Mainnet gates, legal questions, execution order).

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

- **Built-in monitor and alerts (2026-12-11):** checks every 5 minutes, alert history, Telegram/email channels, emergency switches and the audit-chain check. See [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md). Channels need `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` or Resend; **none is set yet**.

- **Built in, but inactive:** the first occurrence of each server error is emailed to `ADMIN_EMAILS` (`src/lib/server/errors.ts`). This needs `RESEND_API_KEY`, `EMAIL_FROM` and `ADMIN_EMAILS`, and **none is set**.
- **Health endpoints:**
  - `GET /api/health`: liveness. No external calls; returns the public build id (`NEXT_PUBLIC_BUILD_SHA`, set by the deploy workflow) and the Mainnet switch. Use this for a load balancer or external pinger. On Cloudflare the Worker entry answers it without starting Next.js (`fastHealth` in `src/lib/server/edge-fast.ts`; values from `.open-next/ozran-build.json`, written at build time), so a frequent pinger costs almost no CPU. HEAD and `?ready=1` still go to the Next.js route.
  - `GET /api/health?ready=1`: readiness. Adds `select 1` on the database with a 3 s budget; **503** when it fails. Rate limited (60/min per IP).
  - `GET /api/status`: detailed dependency checks (database, storage, RPC, market providers, copy executor).
- **Request ids and logs (2026-12-16):** middleware gives every `/api/*` request an `x-request-id` (a well-formed incoming one, 8–64 of `A-Za-z0-9._-`, is kept; anything else is replaced) and returns it on the response. An unhandled error logs one JSON line (`level`, `msg`, `time`, `requestId`, `path`, `error`, first stack frames) and the 500 body carries the same `requestId`, so a user's report can be matched to the log in Cloudflare → Workers → Logs.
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
  - The free plan keeps a short window; paid plans keep longer.
  - **Production uses a new Neon project since 2026-12-23** (`DATABASE_SLEEP.md` section 5). The next line describes the old one.
  - **Checked by the owner in the Neon console on 2026-12-12:** project `my-first-project`, branch `production`, **Free plan, history retention 6 hours**, Postgres 18, AWS US East 1. So Neon can only undo a problem noticed within 6 hours; anything older needs an off-site copy (below) or a paid plan with a longer window.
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
- **When the backup fails:** a message in the owner's Telegram chat and a GitHub issue. To see the message: run `db-backup.yml` with mode `test-alert`; that run fails on purpose, before any database is read. A backup that GitHub never starts gives no message (BUG-020).
- **Daily off-site copy (set up 2026-12-12):** workflow `Database backup (daily, encrypted)` (`.github/workflows/db-backup.yml`, script `scripts/db-backup.sh`).
  - Every day at 02:17 UTC, and on demand from the Actions tab.
  - Dumps production in a read-only session, **restores the dump into a scratch Postgres on the runner and compares it** (same tables, same latest migration, row totals), then encrypts it with gpg AES-256 using the `BACKUP_PASSPHRASE` secret.
  - Only the encrypted file and its SHA-256 are kept, as a workflow artifact for **30 days**. The repository is public, so artifacts are downloadable by signed-in GitHub users: the passphrase is what protects the data. Keep it long (≥ 24 characters) and stored outside GitHub (password manager); without it no backup can be opened.
  - A failed scheduled run is emailed by GitHub (same as the uptime monitor).
- **Restoring from the daily copy:**
  1. Actions → `Database backup (daily, encrypted)` → pick a run → download the artifact and unzip it.
  2. `sha256sum -c SHA256SUMS` (must say OK).
  3. `gpg --decrypt ozran-db-<date>.dump.gpg > ozran.dump` (asks for the passphrase).
  4. Create an empty database (for example a new Neon branch or project) and run
     `pg_restore --no-owner --no-privileges --clean --if-exists --exit-on-error --dbname "<new database URL>" ozran.dump`.
  5. Check row counts, then point Hyperdrive at it only after checking (see "Real restore" above).
  - Rehearsed locally on 2026-12-12 with this exact procedure: restored `User` count equal to the source; a wrong passphrase fails with "Bad session key".

- **Moving to a new Neon project with the workflow** (written 2026-12-23 for BUG-022; `scripts/db-restore.sh`):
  1. Owner: create the project (Postgres 18, AWS US East 1) and put its address in the `PRODUCTION_DATABASE_URL` secret.
  2. Run `db-backup.yml` with mode `restore`, the run number of a good backup, and the tables and rows its log reported. It refuses a database that holds any table, and compares the totals afterwards. The live site is not touched.
  3. With the owner's approval, run it with mode `switch`: it points Hyperdrive at the new database and waits until `/api/status` says the database works.
  4. To go back: put the old address in the secret and run `switch` again.

## 4. Incident response

The full procedure, the emergency switches and what is possible on-chain are in [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md). The table below is the key-specific quick reference.

| Situation | First action (minutes) | Then |
|---|---|---|
| Site bug harming users on Mainnet | Set the GitHub variable `ENABLE_MAINNET` = `false` and re-run "Deploy to Cloudflare" (Mainnet trading and new orders stop; cancelling existing limit/DCA orders keeps working; about 5 min) | Fix, test on Devnet, re-enable |
| Admin wallet compromised | Remove it from the `ADMIN_WALLETS` secret and redeploy. Revoke its sessions (Admin → Users) | Check the fee audit log (Admin → Fees → history) and reset treasuries |
| Fee treasury key compromised | Set `PLATFORM_FEE_TREASURY` to a new address. Update every fee row | Move remaining funds |
| Database credential leak | Rotate the Neon password. Update Hyperdrive and `PRODUCTION_DATABASE_URL` | Revoke all sessions (`UPDATE "Session" SET "revokedAt" = now()`) |
| Google/Helius/VAPID key leak | Rotate at the provider. Update the GitHub secret and redeploy | — |
| Launchpad issue (Devnet today) | Guardian `set_paused` | Programs can only be upgraded by the upgrade authority (Squads after migration) |
| Trading vault issue (Devnet) | Config admin `admin_set_paused_all` (pauses every vault of the config) | Users can always `withdraw` |
| Copy-bot executor key leaked or suspected | Remove `COPY_AUTOMATION_NETWORKS` (GitHub variable) and redeploy; config admin `admin_revoke(<old key>)` | Follow §5 |
| Spam or flood | Cloudflare WAF rule / "Under attack" mode | Tighten the app limits |

Keep a short incident log: time, what happened, what you did, and the follow-up. Tell users through the site banner
or social channels if funds may be affected.

## 5. Copy-bot executor key: rotation and leak response

The executor key (`SWIG_EXECUTOR_KEY`) signs automated copy trades. It holds only a little SOL for network fees. It
cannot withdraw from a vault or move funds out: the vault program only lets it swap inside the vault, within each
owner's caps, and only while the owner has authorised exactly this key (`set_executor`). Users can always `withdraw`.

What a key change does: each vault stores the one executor its owner authorised. After the server switches to a new
key, every vault automation fails its check ("the vault changed (noExecutor)"), stops, and the owner gets a
"Copy bot stopped" notification. The owner opens the copy trading page and turns automation on again; that
transaction authorises the new key (`set_executor`). Nobody is switched over without signing it themselves.

### Planned rotation (for example yearly, or when staff change)

1. On a trusted computer, create the new key: `solana-keygen new --no-bip39-passphrase -o executor-new.json`.
   Never paste it into chat, email or a ticket. Note its public key (`solana-keygen pubkey executor-new.json`).
2. Fund the new public key with a small amount of SOL (Devnet: a faucet; at least 0.05 SOL so the status check shows
   "operational").
3. GitHub → Settings → Secrets → Actions: replace `SWIG_EXECUTOR_KEY` with the content of `executor-new.json`
   (the JSON array). Re-run "Deploy to Cloudflare".
4. Check `/fa/status`: the "Copy bot executor" row shows the new balance. Users are notified as their automation stops.
5. Move the old key's remaining SOL to the treasury with the old key file, then delete the old file securely.
   Optionally ask the config admin to `admin_revoke` the old key so it can never be authorised again.
6. Delete `executor-new.json` from the computer once the secret is saved (GitHub keeps the only copy).

### Leak (or suspected leak)

1. At once: delete the GitHub variable `COPY_AUTOMATION_NETWORKS` (or set it empty) and re-run the deploy. OZRAN's
   server stops sending trades within about 5 minutes. This does not stop a thief who holds the key.
2. Config admin (today the key `ddH2v1x2…`, later Squads): call `admin_revoke(<leaked public key>)`. From that
   transaction on, every vault of the config refuses the key; it is permanent. If unsure which key leaked, call
   `admin_set_paused_all(true)` first: it pauses buying and selling in every vault (withdrawals still work).
   There is no ready-made script for these two instructions in the repository yet; they are built with
   `src/lib/vault/program.ts` like the other instructions and signed by the admin key.
3. Swig automations (older mode) have no admin revoke: each user removes the executor role in their Swig wallet.
   Their on-chain caps limit what a thief can do until then.
4. Rotate as in "Planned rotation" steps 1–4, then switch `COPY_AUTOMATION_NETWORKS` back on.
5. Record the incident (§4) and tell users through the site banner.

## 6. Support tickets and paying a fee back

**Tickets.** Staff get a message on the alert channels (Telegram, e-mail) when a customer opens a ticket, answers in one or
reopens one: number, category, priority, receipt number and a link to it. The customer's words, name and subject are never in
that message. At most 20 messages per hour go out for all customers together; the queue in Admin → Support holds every ticket.
A ticket is saved also when no channel is configured or the message fails.

**A refund.** OZRAN holds no key and cannot send anything, so the owner pays it from the fee wallet:

1. Open the ticket. A customer who used "Ask about this payment" on the receipt, or chose it in the form, has named the payment;
   the search under Admin → Revenue → Ledger finds any other one by receipt number, wallet or transaction, and has the same button.
2. "Record refund" shows the wallet that paid. In your own wallet, send the SOL from the fee wallet named on the receipt to that
   wallet: one transfer per receipt. With a multisig fee wallet, propose and approve the transfer there.
3. After about a minute (the transaction must be final) enter its signature and a reason that the customer may read. The server reads
   the transaction from the network and refuses one that failed, is older than the payment, comes from another wallet, goes to another
   wallet, or is already recorded. The amount and the time come from the network, never from the form.
4. The customer gets a notification, and the refund appears on the receipt, in the ticket and in Admin → Revenue, where it lowers the
   net result of the period in which it was paid back.

Needs the permission `admin.fees.manage`. A wrong entry can be removed; the audit log keeps what it said
(`admin.refund.recorded`, `admin.refund.removed`).

**The books.** Admin → Revenue holds every platform fee, real SOL and test SOL apart: receipts `OZR-000001` upwards are real,
`TEST-…` are not income. The CSV file has the receipt number, time, kind of fee, amount, the price of SOL and the value in dollars at
the time of payment, refunds with their transactions, wallets and the version of the Terms. A payment has no value in dollars when no
live price was known within an hour after it; it is counted as such and never estimated, so look its price up for the books.
Admin → Reports → Platform fees shows the same fees per day, before refunds. Admin → Users → a user lists what that customer paid.

## 7. Reported content and removing it

**Reports.** Projects, launches and tokens made here have a Report button; no account is needed (5 reports an hour from one
address, 20 open reports about one thing). Staff get a message on the alert channels with the reason, the kind of thing and a link,
never with the reporter's words or a name. At most 10 such messages go out per hour; Admin → Reported content holds every report,
the longest waiting first.

**Deciding** needs `admin.projects.moderate` and a reason of at least 10 characters. One decision answers every open report about
the same thing. The owner of the content reads the reason in a notification; signed-in reporters learn the result.

| Decision | A project | A token made here, and its launch |
|---|---|---|
| Remove content | suspended: only its owner and staff can open it; its pictures answer "not found" | description, links and pictures are emptied, also in the metadata address that wallets read; the launch leaves the lists |
| No breach | nothing changes | nothing changes |
| Put back (30 days) | returns to review, not straight to the lists | texts, links, pictures and the place in the lists come back |

What a removal cannot do: a token, its name and its symbol stay on the blockchain; a launch keeps its page, because people who hold
the token must be able to sell; wallets, explorers and other sites can show their own copy of a picture for a while, and a browser
that already had it for up to a day. Pictures on somebody else's server only lose the link to them.

Removed texts and pictures are kept for 30 days in the database, where nothing serves them. The daily job deletes them after that
(`src/lib/server/retention.ts`), so "Put back" ends with them. The audit log keeps who decided what, when and why
(`content.removed`, `content.restored`, `content.report_rejected`), and never the removed text.

If somebody claims a right to a name or a work, ask them for what the form asks for: what is theirs and where it can be checked.
Which notices need an answer within a fixed time, and to whom, depends on the country (docs/COMMERCIAL_READINESS_AUDIT.md, CR-16).
