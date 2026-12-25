# Incident response, monitoring and emergency controls

This document covers what OZRAN watches, how operators are told, and what they can stop.
It also states plainly what **cannot** be done. Nothing here lets an operator move, freeze or seize user funds.

## 1. Monitoring (built in)

The Cloudflare cron runs `runMonitor` (`src/lib/ops/monitor.ts`) at least every 30 minutes, and every 5 minutes while someone is changing data (`DATABASE_SLEEP.md`). You can also trigger it with `POST /api/cron/monitor`, which needs the cron key.

| # | Check | Warning | Critical |
|---|---|---|---|
| 1 | Database `SELECT 1` | slower than 3 s | unreachable: sent straight to the channels, because nothing can be stored |
| 2 | RPC `getSlot` (Devnet; Mainnet when enabled) | slow or erroring | — |
| 3 | Failed copy executions in the last hour | ≥ 3 | ≥ 10 |
| 4 | Copy-automation job lease stuck | more than 15 min past expiry | — |
| 5 | Server error spikes (same error ≥ 20 times, active in the last 15 min) | yes | — |
| 6 | Fee-treasury balance drop between runs (Mainnet) | ≥ 20 % and ≥ 0.5 SOL | ≥ 50 % |
| 7 | Program upgrade authority or deploy slot changed (both programs) | — | always |
| 8 | Emergency switches left on | info only | — |
| 9 | Audit-log hash chain (hourly) | — | broken |

The external uptime workflow (`.github/workflows/uptime-monitor.yml`) is independent of the site and its database. It asks
for a run every 15 minutes, but GitHub starts only 3 to 4 a day (measured 2026-12-21 to 12-24), so it can be hours late.
Since 2026-12-24 it also sends Telegram messages to the owner: one per failed run and one when the site works again. The
site's own alerts (above) get the Telegram secrets with the next deploy. To test the channel, start the workflow with "Only send a Telegram test message".

### Alerts: dedupe, severity, history

- Every alert has a *fingerprint*. A repeat of an open alert increases its count; it does not create a new row.
- **When an alert is sent:**
  - when it is new, or reopened after being resolved;
  - when it escalates (warning → critical);
  - when it is critical and still open (not acknowledged), it is sent again every 6 hours.
  - `info` alerts are never sent.
- When a check passes again, its alert is resolved automatically.
- **Admin → Monitoring** shows open, acknowledged and resolved alerts. You can acknowledge, resolve and reopen them; each of these actions is written to the audit log.
- **Channels:**
  - Telegram needs `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
  - Email (Resend) needs `RESEND_API_KEY`, `EMAIL_FROM` and `ADMIN_EMAILS`.
  - All of these are GitHub secrets that **the owner sets**. Until they are set, alerts are only recorded, and the Monitoring tab says so.
  - "Send test alert" checks delivery.
- Alert text passes through `scrub()`, which removes keys, long addresses, emails and bearer tokens. Notifications contain no secrets.

## 2. Emergency switches (off-chain, built in)

Admin → Monitoring → Emergency switches. Only `admin.settings.manage` can change them. Turning a switch on needs a reason of at least 5 characters and a confirmation step, and every change writes a critical audit entry and raises an alert. The current state is public at `/api/platform/emergency`, so the UI shows a notice and disables the button.

| Switch | What it refuses |
|---|---|
| `tokenCreation` | `/api/tokens/prepare` (building a token-creation transaction) |
| `launchpadNew` | starting a new on-chain sale (`POST /api/projects/{id}/sale`) |
| `launchpadContribute` | the Contribute button (UI). The program itself has no global pause: use the sale guardian (§3) |
| `trading` | `/api/trade/swap`, limit-order and DCA creation; the Swap and Pool buttons (UI) |
| `copyAutomation` | every automated copy execution (cron and webhook) |
| `uploads` | `/api/uploads` |

**Withdrawals, refunds and claims are never switchable.** A switch only stops *new* activity that goes through OZRAN. It cannot stop a user who sends a transaction to a program directly. That is by design, and it is what the on-chain stops in §3 are for.

## 3. On-chain stops: what exists today

| Program | Instruction | Who | Effect | Cannot do |
|---|---|---|---|---|
| Launchpad | `set_paused(true/false)` | the sale's guardian (set per sale) | pauses new contributions to that sale | move funds; block refunds, claims, finalize or cancel |
| Launchpad | `renounce_guardian` | guardian | removes the pause power for good (refused while paused) | — |
| Trading vault | `admin_set_paused_all` | config admin | stops all executor trades in every vault of the config | block `withdraw` |
| Trading vault | `admin_revoke(key)` | config admin | refuses a leaked executor key in every vault, permanently | move funds |
| Trading vault | `set_paused` | vault owner | stops automation in their own vault | — |
| Both | program upgrade | upgrade authority (one key on Devnet; Squads 2-of-3 planned for Mainnet) | replace the code | — only with care: see below |

**What would need a new or upgraded program** (not built, and not to be done without the owner's approval and an audit):

- a global launchpad pause covering every sale;
- per-token freeze by OZRAN. This is deliberately absent: the freeze authority of a created token belongs to its creator (who can revoke it in the Token Creator); OZRAN never holds it;
- any admin withdrawal of user funds. This is deliberately absent and must never be added.

An emergency upgrade replaces the program code. It can fix a bug, but it can also introduce one. On Mainnet it must go through Squads with the same review as any release (docs/MAINNET_DEPLOYMENT.md).

## 4. Response steps

1. **Detect:** an alert in Telegram or email, the Monitoring tab, the uptime workflow, or a user report.
2. **Acknowledge** the alert in Admin → Monitoring, so others know someone is on it and the 6-hourly re-send stops.
3. **Contain:**
   - turn on the narrowest emergency switch;
   - if on-chain funds may be at risk, use the guardian or vault pause from §3;
   - as the widest step, set `ENABLE_MAINNET=false` and redeploy (about 5 minutes).
   - if fees were charged wrongly, switch that fee off first (Admin → Fees), then pay back what was taken: Admin → Finance lists every
     payment with its wallet, and `OPERATIONS.md` §6 describes a refund step by step.
4. **Assess** using the audit log (verify the chain first), the error log, the explorer and the fee history.
5. **Communicate:** publish the incident in Admin → Incidents (it appears on the public Security Center, `/security`, and must contain no secrets, keys, internal hostnames or personal data), and post on social channels if users may be affected. Never ask users for seed phrases or private keys, and say so in the notice.
6. **Fix** on Devnet first, with tests. Programs follow the release process.
7. **Recover:** turn off the switches (with the reason in the audit log), resolve the alert, post a "resolved" update on the incident, and watch for a day.
8. **Review:** write a short post-incident note with timeline, cause, impact and follow-ups in `docs/EVIDENCE.md`.

Key-specific steps (admin wallet, fee treasury, database credentials, executor key) are in `docs/OPERATIONS.md` §4–§5.

## 5. Tamper-evident audit log

- `AuditLog` is append-only in the database. Triggers refuse `DELETE`, `TRUNCATE` and any `UPDATE`, except clearing `actorId` or `ipAddress`, which is needed when a user is deleted or personal data is erased.
- Each row stores `seq`, `prevHash` and `hash`. The hash is `sha256(prevHash | canonical row)` and is computed inside Postgres under an advisory lock, so concurrent inserts cannot fork the chain. The actor is kept in the hashed `actorRef`, so erasing `actorId` does not break the chain.
- "Verify audit log" in Admin → Monitoring, and the hourly monitor check, recompute the chain and report the first broken entry.
- **Limitation:** someone with database owner rights can drop the triggers and rewrite the whole chain consistently. To defend against that, export the latest `hash` regularly to a place the database owner cannot change (an external anchor). This is not set up.

Migration: `prisma/migrations/20261211230000_ops_alerts_audit_chain`.

## 6. Public incident history and the Security Center (2026-12-16)

- **Where:** Admin → Incidents (view: `admin.access`; publish and update: `admin.settings.manage`). Public list: `/security` and `GET /api/platform/incidents`.
- **Model:** `Incident` (title, severity minor/major/critical, status investigating/identified/monitoring/resolved, components, start, resolved time) and `IncidentUpdate` (timeline). Resolving stamps `resolvedAt`; a later non-resolved update reopens it and clears `resolvedAt`.
- **Audit:** every publish and update writes `admin.incident.created` / `admin.incident.updated` to the hash-chained audit log.
- **Nothing is automatic:** alerts from the monitor stay internal (Admin → Monitoring). An operator decides what is published.
- **Security Center facts** (`GET /api/platform/security`): program upgrade authority and last deploy slot read from the chain (5 min cache), the audit-chain check (10 min cache), emergency switches, the Mainnet switch, and `externalAudit: false` (a fixed value until an independent audit report exists). A check that cannot run is shown as "not checked", never as a pass.
- **Migration:** `prisma/migrations/20261216161145_incidents` only adds two tables. Rollback: `DROP TABLE "IncidentUpdate"; DROP TABLE "Incident";` (loses only published incidents).
