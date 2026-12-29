# Release gate

Updated 2026-12-25. Live build `0c4dd2bd1573`. Evidence: [FINAL_RELEASE_VERIFICATION.md](FINAL_RELEASE_VERIFICATION.md).
**The current matrix is [RELEASE_READINESS_MATRIX.md](RELEASE_READINESS_MATRIX.md).** Three separate decisions: a GO for one says nothing about the others. The engineering audit of 2026-12-17, which had this
file name, stays on the branch `stability-validation`.

| Stage | Recommendation today |
|---|---|
| A. Invited Devnet testing | **NO-GO until the conditions below are met.** Can become GO on 2027-01-01 at 00:29 UTC |
| B. Public website launch | **NO-GO** |
| C. Mainnet launch | **NO-GO.** MAINNET DISABLED |

## A. Invited Devnet testing

| Condition | State |
|---|---|
| No open P0 | Met |
| Sign-in with a real phone wallet | Met for iPhone with Phantom |
| Scheduled backup with restore test on the new database | Met, 2026-12-24 |
| Database size limited to 0.25 CU | Met |
| 7 days without a deploy or a fault | **Open**, until 2027-01-01 00:29 UTC |
| Compute hours read after 24 hours, low enough for the whole month | **Open**, owner |
| Administrator can open Admin; authenticator app on | Met, 2026-12-24 |
| The corrected monitor is in use (BUG-028) | Met, 2026-12-24 |
| Owner confirms that Telegram messages arrive | Met, 2026-12-24 |
| Testers are told: Devnet only, market data can be missing for a moment, reload once if a page looks broken after an update (BUG-029) | **Open**; the owner sends the message |

Not required, but useful before inviting: Android and Solflare, and one purchase on Devnet. (`next-release` is live since
2026-12-24 17:32 UTC.)

## B. Public website launch

Everything in A, and:

| Condition | State |
|---|---|
| Hosting that holds normal traffic (BUG-002) | BLOCKED: owner's decision; paid plans were declined so far |
| Database allowance that covers a month (BUG-022) | Not measured |
| Market data that does not refuse one normal visitor (BUG-019) | BLOCKED: provider's limit |
| Alerts that arrive within minutes, not hours (BUG-020) | Partly: the site's own alerts after the next deploy |
| Live branch protected; Cloudflare rate rules | Not done |
| Own domain, legal review, language review by native speakers | Not done |
| Load test on a staging copy | NOT TESTED; staging is prepared, not created |

## C. Mainnet launch

Everything in B, and:

| Condition | State |
|---|---|
| External audit of both programs and the server executor (H-4) | BLOCKED |
| Upgrade authority moved to a multisig (H-3) | Rehearsed on Devnet, not done |
| Administrator on a hardware wallet (H-2) | Not done |
| Final tokenomics approved by the owner | Partly: supply and allocation decided 2026-12-27; place, pool size, cliff and lock tool open |
| Small real-money tests, each approved separately | Not started |
