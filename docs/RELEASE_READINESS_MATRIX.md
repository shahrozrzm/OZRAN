# Release readiness matrix

2026-12-26, 08:20 UTC. Live build `3a5a012af33b`. Three separate decisions: a GO for one says nothing about the others, and a
ready website does not mean a ready token.

| Gate | Decision today | Earliest change |
|---|---|---|
| **A. Invited Devnet testing** | **NO-GO** | 2027-01-01 10:36 UTC, if every condition below is met |
| **B. Public website release** | **NO-GO** | No date: needs decisions about hosting, database and market data |
| **C. Mainnet token launch** | **NO-GO** | No date: needs an external audit first |

## A. Invited Devnet testing

| Condition for GO | State | Evidence |
|---|---|---|
| No open P0 | Met | [OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md) |
| 7 days without a deploy or a P0/P1 fault | **Open** (started 2026-12-25 10:36 UTC) | [PRODUCTION_MONITORING_REPORT.md](PRODUCTION_MONITORING_REPORT.md) |
| Restored backup every day | **Open**; the last one passed on 2026-12-25 | Same page |
| Database hours known and enough for a month | **Open**, owner | BUG-022 |
| BUG-039: the sign-in from the home-screen app passes HS-1 on a real iPhone, or testers are told to use Safari | **Done** | Confirmed by the owner on an iPhone and in the live log, 2026-12-25 |
| Phantom: one buy approved on a real iPhone on Devnet | **Open**, owner | [MANUAL_VERIFICATION.md](MANUAL_VERIFICATION.md), steps 1 to 6 |
| BUG-036: no such errors for signed-in visitors in the live logs | **Open**; the correction is live since 2026-12-25 | Daily log |
| Testers told: Devnet only, market data can be missing for a moment | **Open**, the owner sends it | - |
| Administrator with second factor; alerts arrive from the monitor | Met | 2026-12-24 |

- **Remaining blockers:** the days, the database number, the phone test.
- **Security status:** no critical or serious finding for Devnet use; no real money involved.
- **Test evidence:** [FINAL_STABILIZATION_REPORT.md](FINAL_STABILIZATION_REPORT.md), "Tests".
- **Approval needed:** the owner's yes on the day; one more for each deploy.
- **Useful, not required:** Solflare and Android checks, the branch rule on GitHub.

The phone test of a transaction is new in this list. Earlier versions called it useful only; approving transactions is the main thing
testers will do.

## B. Public website release

Everything in A, and:

| Condition for GO | State |
|---|---|
| Hosting that carries normal traffic (BUG-002) | **Blocked**: Free plan, 10 ms CPU per request. Owner's decision; paid plans were declined so far |
| Database allowance measured for public use (BUG-022) | **Open** |
| Market data that does not refuse normal visitors (BUG-019) | **Blocked**: 10.7 % of requests refused in the last 24 h; a provider key is needed |
| Load test on a staging copy | **Not done**; staging is prepared, not created |
| Solflare, Android and a hardware wallet checked for real | **Not done** |
| Rate rule at Cloudflare (M-6), live branch protected (GH-1) | **Not done** |
| Checks every few minutes from outside GitHub (BUG-020) | **Not done** |
| Own domain, legal review, languages read by native speakers | **Not done** |

- **Security status:** acceptable for a Devnet site; M-6 and GH-1 must be closed.
- **Approvals needed:** hosting and database costs, domain, legal texts, the release itself.

## C. Mainnet token launch

Everything in B, and:

| Condition for GO | State |
|---|---|
| Independent audit of both programs and the server executor (H-4), serious findings closed | **Blocked**: not ordered |
| Programs controlled by a multisig (H-3) | **Not done**; rehearsed on Devnet |
| Administrator and fees on a hardware wallet (H-2) | **Not done** |
| Platform treasury fixed in the program (LP-2) | **Prepared on `program-audit-candidate`, not deployed, not audited** |
| Final token numbers approved in writing by the owner | **Not done** |
| Legal advice about the token in the countries concerned | **Not done** |
| Mainnet rehearsal with small amounts, each approved separately | **Not started** |

- **Security status:** not sufficient. Internal reviews do not replace the audit.
- **Test evidence:** program tests (92 passed) and Devnet runs only. Nothing was ever run with real money.
- **Approvals needed:** the owner's separate, explicit approval for each step. Mainnet was switched on by the owner on 2026-12-27 for services that use established programs of others; $OZRN does not exist.
