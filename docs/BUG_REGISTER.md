# Bug register — full-scale engineering audit (2026-12-17)

Branch `claude/live-qa`. Audit baseline: commit 46468fb. Production at audit time: build `8942f77f8100`
(Cloudflare version `ce9a5220`, code identical to f75e718). **Nothing in this register has been deployed.**
Older entries (BUG-001…BUG-008) keep their history in [BUG_TRACKER.md](BUG_TRACKER.md).

## Severity scale

| Level | Meaning |
|---|---|
| P0 | Active loss of funds, security breach, or total outage. **None found.** |
| P1 | Severe availability problem or risk of losing data |
| P2 | Wrong or missing financial/user records, or user-visible failures, in a main workflow |
| P3 | Authorization gap with limited reach, misleading reporting, visible defect |
| P4 | Minor: rare edge case, logging, robustness |

## Summary

| ID | Sev. | Title | Status |
|---|---|---|---|
| BUG-002 | P1 | Cloudflare error 1102 (Free plan CPU limit) under sustained load | OPEN: cause not settled, see BUG_TRACKER |
| BUG-009 | P1 | Daily database backup has never succeeded: `BACKUP_PASSPHRASE` secret not set | OPEN: owner action |
| BUG-005 | P2 | Token created on chain is not recorded if the tab closes after signing | FIXED on branch (c9292b3), not deployed |
| BUG-008 | P2 | Market cache shared in-flight promises across requests (one killed request → 500s for others) | FIXED on branch (89b9490), not deployed |
| BUG-010 | P3 | RESTRICTED accounts could still edit, submit and launch launchpad projects | FIXED on branch (7a6bc01) |
| BUG-011 | P3 | Fee reconciliation reported RPC errors as missing receipts (false security audit entries) | FIXED on branch (6e23180) |
| BUG-014 | P3 | Launch edit on an approved project could stay public without review | FIXED on branch (71efe46) |
| BUG-017 | P3 | A failed token-creation check could overwrite another user's transaction record | FIXED on branch (6b053a3) |
| BUG-007 | P3 | Two translation keys missing in all 6 locales; checker could not see it | FIXED on branch (1f3646c) |
| BUG-013 | P4 | Web push cached a failed VAPID key import for the life of the instance | FIXED on branch (730b466) |
| BUG-015 | P4 | One fee payment can be counted for two creations in a crafted transaction; second creation stuck | FIXED on branch (6b053a3) |
| BUG-016 | P4 | Four errors silently ignored (cron sync, sale mirror, two alerts) | FIXED on branch (2133b11) |
| BUG-018 | P4 | Transaction Center listed every recorded token creation twice | FIXED on branch (d4ee1c3) |
| BUG-006 | P4 | Devnet evidence script seeds less liquidity than the executor's safety screen needs | OPEN (test script only) |

Fixed earlier and not re-opened: BUG-001 (deployed), BUG-003, BUG-004 (tests).

---

## BUG-002 — error 1102 under sustained load (P1)

- **Description:** part of live requests fail with Cloudflare error 1102 ("Worker exceeded resource limits").
- **Root cause:** Workers Free plan allows 10 ms CPU per request. Dynamic pages and API routes need more on a cold
  isolate (Prisma client and query compiler, Next.js page modules). The limit is enforced in bursts after sustained
  load; requests at 10–26 ms are sometimes killed while far bigger ones pass. See [ROOT_CAUSE_ANALYSIS.md](ROOT_CAUSE_ANALYSIS.md).
- **Files:** `worker.ts`, `src/lib/server/db.ts`, `src/lib/server/db-adapter.ts`, `src/lib/server/edge-fast.ts`, OpenNext build.
- **Reproduce:** sustained mixed traffic for ~25 minutes (`mix2.sh`, `prodcheck.cjs` in the QA scratchpad); watch the
  Cloudflare tail for `exceededCpu`.
- **User impact:** intermittent error page or failed API call; retry usually works.
- **Security / financial impact:** none found. Writes are atomic and idempotent, so a killed request does not leave a
  half-written record (checked for token creation, trade recording, wallet sign-in).
- **Proposed fix:** owner decision. Either the Workers Paid plan (rejected by the owner for now), or more CPU work
  (steps 3+4 were deployed and rolled back today; a fair test needs a 50/50 gradual deployment).
- **Regression test:** `tests/unit/worker-warmup.test.ts` (warm-up safety); production protocol in BUG_TRACKER.
- **Evidence:** BUG_TRACKER "Steps 3 + 4 deployed and ROLLED BACK"; tail runs 50019553723, 50021611308, 50024745110.
- **Status:** OPEN.

## BUG-009 — no database backup has ever completed (P1)

- **Description:** the workflow "Database backup (daily, encrypted)" fails at its first step on every run.
- **Root cause:** the repository secret `BACKUP_PASSPHRASE` is not set (the job log shows the variable empty; the
  value of any secret was not and cannot be read). The workflow refuses to run without it, as designed.
- **Files:** `.github/workflows/db-backup.yml`, `scripts/db-backup.sh`.
- **Reproduce:** `gh run list -R shahrozrzm/OZRAN --workflow "Database backup (daily, encrypted)"` → 5 of 5 failed
  (2026-12-13 … 2026-12-17), each in ~9 s at "Check settings".
- **User impact:** none today; in a database incident there is no off-site copy to restore from, only whatever
  Neon itself keeps (its restore window on the current plan was not checked in this audit).
- **Security / financial impact:** potential loss of all account, token, fee-receipt and audit-log records.
- **Proposed fix:** owner sets `BACKUP_PASSPHRASE` (≥ 24 characters, kept offline) in GitHub → Settings → Secrets and
  variables → Actions, then runs the workflow once by hand. No code change needed.
- **Regression test:** the workflow itself (dump → restore into a scratch database → compare tables, row counts and
  latest migration → encrypt → decrypt check).
- **Evidence:** run 50009961487 log; **local restore drill passed** with the same script against the local database
  (64 tables, 13 343 rows identical after restore, same latest migration, encrypt + decrypt check OK, 2 s).
- **Status:** OPEN — owner action.

## BUG-005 — token not recorded when the tab closes after signing (P2)

- **Description:** if the creator closes the tab after the wallet signs but before the page reports "created", the
  token and the platform fee are on chain but the creation stays PREPARED: no My Tokens entry, no fee receipt.
- **Root cause:** `src/components/tokens/create-wizard.tsx` generates the mint keypair after `prepare`, signs, waits
  for confirmation, and only then sends `{signature, mint}` to `/api/tokens/creations/[id]/submit`. Nothing is
  persisted between signing and submitting, and the server does not know the mint before submit, so it cannot find
  the transaction itself.
- **Files:** `src/components/tokens/create-wizard.tsx`, `src/app/api/tokens/creations/*`, `src/lib/server/token-creations.ts`.
- **Reproduce:** Devnet Token Creator → sign → close the tab at once. Seen in QA (tokens QAB1, QAB2).
- **User impact:** paid creation missing from the account; Transaction Center also showed two entries for one creation.
- **Security / financial impact:** fee received but no receipt in the revenue ledger (under-reported revenue, user
  has no receipt). No loss of funds.
- **Fix (approved by the owner, commit c9292b3):**
  1. Client (`create-wizard.tsx`): the mint keypair is made before `prepare` and its address is sent with it. Right
     after the wallet sends the transaction, `{creationId, mint, signature, network, symbol}` is kept in local storage
     (`src/lib/client/pending-creations.ts`) until the server gives a final status. The next visit to the Token
     Creator re-submits it through the existing submit route. No key is stored. A storage that refuses writes does not
     break the flow.
  2. `prepare` accepts an optional `mint` (older open pages send none) and stores it. `submit` accepts only that mint
     for a creation prepared with one.
  3. Server: `reconcileCreations()` runs with the monitor job (every 5 minutes; at most 5 creations per run; one query
     when there is nothing to do). SUBMITTED creations are re-checked with `finalizeCreation`. PREPARED creations with
     a mint, 2 to 30 minutes old, get the mint's creation transaction from `getSignaturesForAddress` (oldest
     successful signature; no guess if the history is longer than 3 000 entries), are claimed exactly as the submit
     route claims them, and are verified by the same `finalizeCreation`. Per-creation errors are logged and counted;
     a failure of the whole job is logged and reported as `null`, never thrown.
  - No schema change: `TokenCreation.mint` was already nullable. Nothing is recorded without the existing on-chain
    verification.
- **Regression tests:** `tests/integration/token-reconcile.db.test.ts`, `tests/integration/token-prepare-mint.db.test.ts`,
  `tests/integration/token-submit-race.db.test.ts` (+1), `tests/unit/pending-creations.test.ts`. The server-side tests
  fail on the old code. The signature lookup was also run read-only on Devnet for QAB1 and QAB2: it returns their
  recorded creation signatures.
- **Limits:** creations already left PREPARED before this change have no stored mint and are not recovered (QAB1 and
  QAB2 were recorded by hand during QA). Creations older than 30 minutes are not looked at. Not yet run against a
  real wallet-signed Devnet creation with the page closed (no transaction was sent in this audit).
- **Status:** FIXED on branch (c9292b3), not deployed.

## BUG-008 — shared in-flight promise across requests (P2)

- **Description:** `cached()` de-duplicated concurrent calls with one process-wide map of promises.
- **Root cause:** on Workers, a request that awaits a promise created by another request fails when that request is
  cancelled or killed ("This promise was created by a request that has since ended"), giving HTTP 500.
- **Files:** `src/lib/market/cache.ts`.
- **Reproduce:** tail 49972892312 (`/api/launchpad/curves/<address>`); unit test reproduces the mechanism.
- **User impact:** extra 500s whenever one request is killed by 1102 or a client disconnects.
- **Security / financial impact:** none (read-only data).
- **Fix:** on Workers the in-flight map is per request (keyed by the request's `ExecutionContext`, like the database
  adapter); finished values are still shared (TTL store and edge cache). Outside a request nothing is shared in flight.
  Node keeps the process-wide map.
- **Regression test:** `tests/unit/cache.test.ts` "in-flight calls are per request on Workers" (4 tests).
- **Evidence:** the same scenario with process-wide sharing fails ("promise rejected … request A was killed").
- **Status:** FIXED on branch (89b9490). **Not verified in production** (not deployed).

## BUG-010 — RESTRICTED accounts could change launchpad projects (P3)

- **Description:** `POST /api/projects` refuses RESTRICTED accounts, but `PATCH /api/projects/[id]`, `/submit`,
  `PUT /launch` and `POST /sale` did not.
- **Root cause:** those routes authorize with `loadProject({ forEdit })`, which checked ownership and SUSPENDED
  projects only; `requireActiveUser` was never called.
- **Files:** `src/lib/server/projects.ts`, `src/app/api/projects/[id]/route.ts`.
- **Reproduce:** restrict an account that owns a project; PATCH it → was 400/200, not 403.
- **User impact:** an admin's restriction did not stop the user from publishing launchpad content for review or
  attaching a sale.
- **Security / financial impact:** authorization gap; moderators still review before anything is public, and on-chain
  sale contributions do not depend on this check.
- **Fix:** `loadProject` refuses RESTRICTED accounts for edits (same 403 and message as `requireActiveUser`), using the
  session it already loaded (no extra query). Deleting one's own draft stays allowed.
- **Regression test:** `tests/integration/project-restricted.db.test.ts` (3 tests, real database).
- **Evidence:** fails on old code: `expected 400 to be 403`.
- **Status:** FIXED on branch (7a6bc01).

## BUG-011 — reconciliation reported RPC errors as missing receipts (P3)

- **Description:** `GET /api/admin/reconcile` turned any `getTransaction` error into "no transaction".
- **Root cause:** `.catch(() => null)` on the RPC call, and `null` means "missing" in `reconcileReceipt`.
- **Files:** `src/app/api/admin/reconcile/route.ts`, `src/lib/finance/reconcile.ts`.
- **Reproduce:** rate-limited or unavailable RPC during a reconciliation run.
- **User impact (admins):** false "missing on chain" results and a false `finance.reconcile.discrepancy` warning in
  the security audit log.
- **Security / financial impact:** misleading financial-control signal (alarm fatigue, or a wrong investigation).
- **Fix:** RPC failure → status `unverified` with the error. `summary.ok` stays false (not everything was checked); new
  `summary.discrepancy` is true only for receipts the chain contradicts, and only that writes the audit entry.
- **Regression test:** `tests/unit/reconcile.test.ts` (+3), `tests/unit/reconcile-route.test.ts` (2).
- **Evidence:** fails on old code: `expected ['match','missing'] to deeply equal ['match','unverified']`.
- **Status:** FIXED on branch (6e23180).

## BUG-014 — launch edit could stay public without review (P3)

- **Description:** `PUT /api/projects/[id]/launch` on an APPROVED project saved the parameters first and then moved
  the project back to review with `.catch(() => null)`.
- **Root cause:** the catch was meant for a concurrent-edit conflict but swallowed every error.
- **Files:** `src/app/api/projects/[id]/launch/route.ts`.
- **Reproduce:** database error during the status move → reply 200, project still APPROVED with new parameters.
- **User impact:** investors could see sale parameters no moderator reviewed (rare: needs a failure at that moment).
- **Security / financial impact:** moderation bypass in an edge case.
- **Fix:** move to review first, not caught (409 on conflict, 500 otherwise), then save. A failure after the move only
  leaves the listing in review. Same pattern as `PATCH /api/projects/[id]`.
- **Regression test:** `tests/integration/project-launch-review.db.test.ts` (2 tests, real database).
- **Evidence:** fails on old code: `expected 200 to be 500`.
- **Status:** FIXED on branch (71efe46).

## BUG-007 — missing translation keys (P3)

- **Description:** curve wizard showed the raw key `curves.create.fees`; the roadmap textarea in the project form had
  the raw key `common.description` as its accessible name (screen readers read it out).
- **Root cause:** keys never added to `en.json`; `scripts/check-i18n.ts` compares locales with English only.
- **Files:** `src/messages/{en,zh,es,ar,fa,ru}.json`; `curve-create.tsx:538`, `project-form.tsx:154`.
- **Fix:** keys added in all 6 locales, using the terms already used elsewhere in each locale.
- **Regression test:** `tests/unit/i18n-usage.test.ts` scans 538 source files: 3 250 literal `t()` calls and 235 template keys.
- **Evidence:** fails on old messages, listing exactly the two keys.
- **Status:** FIXED on branch (1f3646c).

## BUG-013 — web push kept a failed key import (P4)

- **Root cause / fix:** `pushToUser` cached the `importVapidKey` promise; a rejection stayed cached until the key
  changed. A failed import is now dropped. File `src/lib/server/web-push.ts`.
- **Impact:** push notifications silently stop for that instance (in-app notifications unaffected).
- **Regression test:** `tests/unit/web-push-key-retry.test.ts` (fails on old code: 1 import instead of 2).
- **Status:** FIXED on branch (730b466).

## BUG-015 — one fee counted for two creations (P4)

- **Description:** `verifyTokenCreation` checks the treasury's balance increase in the transaction. A hand-built
  transaction that creates two prepared mints and pays one fee passes for both. The first creation records the
  receipt; the second fails the `FeeReceipt (signature, network, feeKey)` unique constraint inside the confirm
  transaction, so it stays SUBMITTED and every status poll answers 500.
- **Files:** `src/lib/solana/verify-token.ts`, `src/lib/server/token-creations.ts`.
- **Reproduce:** not possible from the UI (it builds one mint per transaction); needs a custom transaction.
- **Impact:** no gain for the user (the second token gets no platform record); log noise and a stuck row.
- **Fix (commit 6b053a3):** before confirming, `finalizeCreation` looks for a token-creation receipt of the same
  signature and network. If it belongs to another creation, this creation is marked FAILED ("The platform fee in this
  transaction was already counted for another token creation"). The first creation and its records are untouched.
- **Regression test:** `tests/integration/token-finalize-guards.db.test.ts` (fails on the old code with
  `Unique constraint failed on the constraint: FeeReceipt_signature_network_feeKey_key`).
- **Status:** FIXED on branch (6b053a3).

## BUG-017 — a failed check could overwrite another user's transaction record (P3)

- **Found:** while working on BUG-005, by reading `finalizeCreation`.
- **Description:** the submit route accepts any signature from the client. When the on-chain check failed,
  `finalizeCreation` upserted the `Transaction` row of that signature with `status: FAILED` without checking whose row
  it was. User B could submit user A's confirmed creation signature for one of B's own creations: the check fails
  (wrong wallet), and A's record in the Transaction Center turned FAILED. B could also create a FAILED record for A's
  signature before A's own was written.
- **Files:** `src/lib/server/token-creations.ts`, `src/lib/solana/verify-token.ts`.
- **Impact:** a user's transaction history could be falsified by another signed-in user. Tokens, fee receipts and funds
  were not affected (they are written only on the confirmed path, which requires the creator's own wallet).
- **Fix (commit 6b053a3):**
  - `verifyTokenCreation` flags a transaction not paid and signed by the creator wallet as `foreign`. This check now
    runs before the on-chain result, so another user's failed transaction is also foreign.
  - A foreign transaction gets no record.
  - Otherwise a missing record is created, and an existing record is changed only if it belongs to this user and is
    not CONFIRMED.
- **Regression tests:** `tests/integration/token-finalize-guards.db.test.ts` (3 BUG-017 tests plus one showing that the
  user's own failed transaction is still recorded), `tests/unit/verify-token.test.ts` (+1). Fail on the old code.
- **Not checked:** whether this was ever used in production (the production database was not queried in this audit).
- **Status:** FIXED on branch (6b053a3).

## BUG-016 — errors silently ignored (P4)

- `cron/curves`: a curve sync that threw counted as 0, no log → now logged and listed in the report (`syncErrors`).
- `projects/[id]/sale` GET: failed mirror update of launch status ignored → now logged.
- `curve-migrator`: failure to raise the "manual intervention" alert ignored → now logged.
- `admin/emergency`: failure to raise the alert after a switch change ignored → now logged.
- **Regression test:** `tests/unit/cron-curves-errors.test.ts` (fails on old code: no `syncErrors`).
- **Status:** FIXED on branch (2133b11).

## BUG-018 — token creation listed twice in the Transaction Center (P4)

- **Description:** a token creation also writes a `Transaction` row (kind `token_create`) with the same signature. The
  Transaction Center merges both sources and de-duplicated only swaps, so each recorded creation appeared twice. Seen
  in QA together with BUG-005.
- **Files:** `src/lib/server/tx-center.ts` (used by `/api/me/transactions` and the developer API `/api/v1/me/transactions`).
- **Fix (commit d4ee1c3):** the creation entry is kept (token and platform fee) and takes the network fee from the
  record; the record is not listed again. Display only; no record is changed. Developer-API callers no longer get the
  duplicate `token_create` entry.
- **Regression test:** `tests/integration/tx-center-creator.db.test.ts` (+1; old code: "expected [ … ] to have a
  length of 1 but got 2").
- **Status:** FIXED on branch (d4ee1c3).

## BUG-006 — evidence script below the safety screen (P4)
Unchanged: see BUG_TRACKER. Test script only.

## Observations (not defects, no change made)

| ID | Observation |
|---|---|
| OBS-1 | Moderators (`admin.audit.view`) can acknowledge/resolve ops alerts and mark errors resolved. Audit-logged; a separate permission would be a design change, not made. |
| OBS-2 | npm audit: 7 moderate (prod). All come from `stream-json` via `jayson` via `@solana/web3.js`. `web3.js` loads only `jayson/lib/client/browser`, which does not load `stream-json`; the vulnerable parser is not reachable. The fix is `@solana/web3.js` v3 (major), not done. |
| OBS-3 | Uploads check `Content-Length` before reading; a body without that header is read in full before the 2 MB check (platform request limits still apply). |
| OBS-4 | The RPC proxy's general per-IP budget counts a batch (≤ 20 calls) as one request; `sendTransaction` and `getProgramAccounts` are counted per call. |
| OBS-5 | Webhook URL guard is name-based (https, port 443, no IP literals, no internal names, no redirects); it does not resolve DNS. On Workers this relies on the platform not routing to private networks — not verified in this audit. |
| OBS-6 | GitHub Actions warns that `actions/checkout@v4` (Node 20) is forced onto Node 24; Rust dependency `proc-macro-error2` has a future-incompatibility warning. |
