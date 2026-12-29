# Root cause analysis — engineering audit (2026-12-17)

Register: [BUG_REGISTER.md](BUG_REGISTER.md). Production history of BUG-001/002/008: [BUG_TRACKER.md](BUG_TRACKER.md).

## Common patterns behind the defects

| Pattern | Defects | What went wrong |
|---|---|---|
| Error swallowed with `.catch(() => null / {} / 0)` | BUG-011, BUG-014, BUG-016 | A catch written for one expected case (conflict, "not found") also hid unexpected failures, and the code went on as if it had succeeded. |
| Promise cached in module scope | BUG-008, BUG-013 | A module-level promise outlives the request that created it: on Workers it fails other requests; once rejected it stays rejected. |
| Authorization helper with an implicit contract | BUG-010 | `loadProject({ forEdit })` reads as "may edit" but only checked ownership; account status was checked only where routes also called `requireActiveUser`. |
| Checker blind spot | BUG-007 | `check-i18n` compares locales with English only, so a key missing from English (and therefore from all six) was invisible. |
| State held only in the page | BUG-005 | The only copy of the signature and mint between "signed" and "recorded" was the open browser tab. |
| Verification by aggregate | BUG-015 | The fee check looks at the treasury's balance change in the transaction, not at which creation the payment belongs to. |
| Client input used as a record key | BUG-017 | The failure path wrote to the record of a client-supplied signature without checking whose record it was. |
| Two sources, one event | BUG-018 | A creation and its transaction record were both listed; the merge de-duplicated only swaps. |
| Operations configuration | BUG-009 | The backup job was built and documented but depends on a secret that was never set; its failures went unnoticed for five days. |
| Platform limit | BUG-002 | Free-plan CPU budget smaller than cold-start work of dynamic routes; enforcement is bursty. |

## BUG-002 — error 1102

**Chain of causes**

1. The Workers Free plan gives 10 ms CPU per request.
2. A fresh isolate's first dynamic request pays for:
   - loading the route's server modules;
   - building the Prisma client (the query compiler parses the schema);
   - the first database connection.
   It measured 158–173 ms CPU on `/api/me`.
3. Steps 1–2 (fast paths, one shared Prisma client per isolate, request-scoped connections) cut most routes' typical
   CPU. Steps 3+4 (page shells, startup warm-up) moved the cold cost into Worker startup (275 ms, inside the 1 s
   limit), bringing first-request CPU to 3–12 ms.
4. 1102s still came in bursts:
   - with steps 3+4: 18 of 743 tail events;
   - with the old code, after ~25 minutes of continuous traffic: 7 within one minute, at 10–26 ms CPU.

**Conclusion:** enforcement is allowance-based rather than strictly per request. Comparisons between versions minutes apart, under different cumulative load, cannot show which version is better.

**Not established:** whether steps 3+4 increase or decrease 1102 under equal load. Settling it needs a 50/50 gradual
deployment with the tail split per version.

**The 10 warm-up / initialization checks (Phase 3)** were done during the steps 3+4 deployment. Results:
- Startup time: 275 ms.
- Warm-up: `5/5` reported by every isolate.
- Warm-up abuse blocked: the reserved id is refused from clients, and the window flag is required.
- `/api/me`: 60/60, then 59/60.
- Warmed routes: no 500s.
- Database routes: OK.
- CPU was measured separately from wall time.
- 1102, 500 and other 5xx were monitored.
- Wallet sign-in and CSRF checks: OK.
- Compared against the baseline.

Evidence is in BUG_TRACKER.

## BUG-005 — token not recorded after tab close

**Why it happens**
- `create-wizard.tsx` order: `prepare` (server stores the requested parameters) → generate the mint keypair → build
  and sign the transaction → send → wait for confirmation → `submit {signature, mint}`.
- The server learns the mint and signature only at the last step.
- If the page is gone, the server has a PREPARED row with no mint, and nothing in the database ties it to the chain.

**Why it was not caught**
- e2e tests run the flow in one page session.
- The submit route is idempotent and verified on chain, but it is never called.

**Fix (c9292b3)**
- The server gets the mint at `prepare`, so the monitor job can find the transaction by itself (`getSignaturesForAddress(mint)`).
- The page keeps a resumable record in local storage and re-submits it on the next visit.
- Both paths end in the existing `finalizeCreation`, which re-verifies everything on chain.

## BUG-008 — shared in-flight promise

- `cached()` used a module-level `Map<string, Promise>` so that concurrent requests for the same data make one upstream call.
- On Workers, I/O and promises belong to the request that started them. When that request ends early (1102, client gone), a second request awaiting the same promise fails with "This promise was created by a request that has since ended".
- It surfaced as 500s on `/api/launchpad/curves/<address>` exactly when 1102s happened.
- The database adapter already solved the same problem by keying connections per `ExecutionContext`; the cache now does the same.

## BUG-010 — RESTRICTED bypass

- Account status is enforced by `requireActiveUser()`. Routes that build on `loadProject` never called it.
- `loadProject` was written for visibility and ownership. The RESTRICTED check was added route by route (for example F-10 for copy trading), and the project routes behind `loadProject` were missed.
- The fix puts the status check where the "may edit" decision is made, so every current and future `forEdit` caller gets it.

## BUG-011 / BUG-014 / BUG-016 — swallowed errors

- **BUG-011:** "RPC failed" and "chain has no such transaction" were collapsed into one value (`null`). A financial control then reported a fact (missing receipt) it had not observed.
- **BUG-014:** the catch assumed the only possible failure was "someone else already moved it". It also ran after the save, so a failure left the opposite of the intended state (public, unreviewed).
- **BUG-016:** each catch kept a background job going (good) but left no trace (bad). Now they log, and the cron also reports failures.

## BUG-013 — cached rejection

- The VAPID key import promise was memoized by public key only. A rejected promise is a valid cache value, so one transient failure became permanent for that instance.

## BUG-015 — fee counted twice

- The verifier proves "the treasury received at least the fee in this transaction".
- Two creations that point at the same transaction each see the same increase.
- The ledger's unique constraint stops the double receipt, but inside the confirm transaction. The second creation then can neither confirm nor fail.
- Fix (6b053a3): the receipt is looked up before confirming; a receipt of another creation makes this one fail cleanly.

## BUG-017 — another user's record overwritten

- The signature is client input. The success path is safe because it needs the creator's own wallet as signer.
- The failure path wrote to "the record of this signature" with an upsert keyed only on the signature, so it reached
  records it did not own. The design assumed a failed check concerns the submitter's own transaction.
- Fix (6b053a3): a transaction not signed by the creator wallet is flagged `foreign` and gets no record; otherwise only
  this user's non-confirmed record is changed.

## BUG-018 — duplicate entry

- Two sources describe one creation (the creation row and its transaction record). The merge de-duplicated only swaps.

## BUG-009 — backups never ran

- The workflow fails closed when `BACKUP_PASSPHRASE` is missing (correct).
- Nothing alerts when a scheduled workflow keeps failing: the uptime monitor checks the site, not GitHub Actions.
- The workflow and a local test of the same script both work. The missing piece is one owner-only secret.
