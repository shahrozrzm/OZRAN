# OZRAN — final post-implementation audit (2026-12-12)

**Overall: NOT Mainnet-ready as a whole.**

- The non-custodial web features work on Devnet with evidence, and they can run on Mainnet behind the Mainnet switch.
- The OZRAN programs (Launchpad, Trading Vault), automated copy trading and the $OZRN token must stay off Mainnet.
- Before any of those can go live, all of these are still open:
  - an independent audit;
  - a Squads multisig for program authority;
  - a legal review;
  - backups with a rehearsed restore;
  - the owner's approval.

During this audit:

- no SOL was spent;
- no program was deployed or upgraded;
- no token or pool was created;
- no Mainnet transaction was sent;
- no paid service was activated;
- no secret was read.

Status words follow the audit brief:

- COMPLETE
- PARTIALLY COMPLETE
- NOT IMPLEMENTED
- SIMULATED ONLY
- DEVNET VERIFIED
- MAINNET VERIFIED
- BLOCKED
- REQUIRES EXTERNAL AUDIT
- REQUIRES OWNER APPROVAL

**No feature is MAINNET VERIFIED.** No owner Mainnet smoke test (M1–M7) has been recorded in `EVIDENCE.md`.

## 1. Implementation matrix

"Evidence" points to code, tests or `docs/EVIDENCE.md`. Every Devnet claim has transaction signatures there.

| # | Feature | Status | Evidence / what is missing |
|---|---|---|---|
| 1 | Wallet sign-in (SIWS), sessions (30-day sliding, revocable, hashed tokens) | COMPLETE | `src/lib/server/session.ts`, `auth/siws.ts`; unit and e2e tests |
| 2 | Google sign-in | PARTIALLY COMPLETE | Code done. Manual check on the live site is still open (`MANUAL_VERIFICATION.md`) |
| 3 | Phantom extension and mobile deep-link | PARTIALLY COMPLETE | e2e with a mocked wallet passes in Chromium/Firefox/WebKit. A real-phone test is not recorded |
| 4 | Six locales (en, fa, ar, ru, zh, es), RTL | COMPLETE | `check-i18n`: 3,302 keys, 0 problems |
| 5 | Market data, charts, scanners, watchlists | COMPLETE | Keyless providers are rate-limited. Charts fall back to a direct browser fetch (commit `7c81223`) |
| 6 | Token Creator (SPL + Token-2022), mint more, revoke, immutable | DEVNET VERIFIED | `EVIDENCE.md` §token tests. Mainnet path in code, owner smoke test not done |
| 7 | Platform fee + receipts + treasury lock | DEVNET VERIFIED | Receipt OZR-000001; `fee-treasuries.ts` lock (R-1) |
| 8 | Swaps (Jupiter, Mainnet only) | REQUIRES OWNER APPROVAL | Code and unit tests. No owner Mainnet smoke test yet. Jupiter has no Devnet |
| 9 | Devnet pool trades (Raydium CPMM) | DEVNET VERIFIED | `EVIDENCE.md` pool create, buy and sell |
| 10 | Limit orders, DCA (Jupiter Trigger/Recurring, Mainnet only) | REQUIRES OWNER APPROVAL | Server now refuses *creating* orders when Mainnet is off (cancel always allowed), commit `ea38f56` |
| 11 | LP creation (CPMM) | DEVNET VERIFIED | Devnet trade screen and launchpad finalisation. No Mainnet pool exists. Creating one needs the owner's capital and approval |
| 12 | Launchpad program + sale UI | DEVNET VERIFIED · REQUIRES EXTERNAL AUDIT | Program `9Zi8ZDHr…` on Devnet, hash re-read 2026-12-12 matches. `LAUNCHPAD_MAINNET` off |
| 13 | Trading Vault program | DEVNET VERIFIED · REQUIRES EXTERNAL AUDIT | Program `5PTATNYp…` on Devnet, hash `56bdf9fe…` re-read 2026-12-12 matches stage C. Not on Mainnet |
| 14 | Automated copy trading | DEVNET VERIFIED (Devnet), BLOCKED on Mainnet | `MAINNET_AUTOMATION_ALLOWED = false` hard lock; Devnet smoke and executor runs in `EVIDENCE.md` |
| 15 | Paper copy mode, leader track record | COMPLETE | Unit tests |
| 16 | Squads multisig vaults (user feature) | DEVNET VERIFIED | Devnet 2-of-3 rehearsal (`EVIDENCE.md`) |
| 17 | Program upgrade authority on a multisig | REQUIRES OWNER APPROVAL | Automated Devnet rehearsal done. Real authority is still a single Devnet key |
| 18 | $OZRN token | SIMULATED ONLY | `OZRN_TOKENOMICS_SCENARIOS.md`. No Mainnet mint; allocations not final (owner) |
| 19 | Trust Score, Launch Simulator | COMPLETE (simulator is SIMULATED ONLY by design) | `TRUST_AND_SIMULATOR.md` |
| 20 | Intelligence (radar, unlocks, risk, governance polls) | COMPLETE | `INTELLIGENCE.md`; polls are off-chain |
| 21 | Finance dashboard / treasury | COMPLETE | Revenue by source, expenses (void, never delete), CSV |
| 22 | Support tickets | COMPLETE | Refuses seed phrases and keys |
| 23 | Monitoring + alert history | PARTIALLY COMPLETE | Cron monitor, 9 checks. Telegram/email need the owner's secrets. Uptime workflow runs green |
| 24 | Emergency switches + incident response | COMPLETE | 6 switches; no switch can move user funds |
| 25 | Rate limiting (shared, Postgres) | COMPLETE | `rate-limit.ts` |
| 26 | Tamper-evident audit log, reconciliation | COMPLETE | Hash chain with triggers; `GET /api/admin/reconcile` |
| 27 | CSP | PARTIALLY COMPLETE | `frame-ancestors`, `object-src`, `base-uri` enforced. `script-src` still has `'unsafe-inline'`. Trusted Types is Report-Only (`CSP_PLAN.md`) |
| 28 | WAF rules | REQUIRES OWNER APPROVAL | Cloudflare dashboard setting |
| 29 | Backups + restore rehearsal | BLOCKED | Owner storage and a Neon restore rehearsal |
| 30 | Independent audit (programs + executor) | REQUIRES EXTERNAL AUDIT | `AUDIT_PACKAGE.md` ready to send |
| 31 | Coverage-guided fuzzing | NOT IMPLEMENTED | Property tests (proptest) exist, a fuzzer does not |
| 32 | Legal pages | PARTIALLY COMPLETE | Text done. Legal review and entity fields (owner) |
| 33 | PWA, web push | PARTIALLY COMPLETE | Code done. Push on a real phone not recorded |
| 34 | Mainnet configuration gate | COMPLETE | §2 below |

**Counts, one status per row** (a row with two statuses counts under the stricter one):

| Status | Rows |
|---|---|
| COMPLETE | 12 |
| PARTIALLY COMPLETE | 6 |
| DEVNET VERIFIED | 5 |
| DEVNET VERIFIED · REQUIRES EXTERNAL AUDIT | 2 |
| REQUIRES OWNER APPROVAL | 4 |
| REQUIRES EXTERNAL AUDIT | 1 |
| BLOCKED | 2 (backups; automated copy trading on Mainnet) |
| SIMULATED ONLY | 1 ($OZRN) |
| NOT IMPLEMENTED | 1 (fuzzing) |
| MAINNET VERIFIED | 0 |
| **Total** | **34** |

## 2. Mainnet configuration audit

**Finding (fixed in `ea38f56`).** `deploy-cloudflare.yml` used `vars.ENABLE_MAINNET || 'true'`. A missing or empty
variable therefore turned Mainnet **on**. Any value other than `true` was silently treated as off, so a typo was not
reported.

**Fix:**

- `scripts/resolve-mainnet-flags.mjs` handles the variable as follows:

  | Value | Result |
  |---|---|
  | missing or empty | `false`, with a CI warning |
  | `true` / `false` (any case, trimmed) | used as given |
  | anything else | fails the deploy |
  | `LAUNCHPAD_MAINNET=true` while Mainnet is off | fails the deploy |

- `wrangler.jsonc` ships `"false"`.
- The deploy writes the selection to the job summary.

**Tests.** `tests/unit/mainnet-flags.test.ts` has 8 tests. They check that:

- the resolver behaves as in the table above;
- the CLI works;
- the workflow has no `|| 'true'`;
- the resolver runs before deploy;
- wrangler ships `false`.

**Bypass review:**

- The app reads `NEXT_PUBLIC_ENABLE_MAINNET === "true"` (strict).
- Copy automation on Mainnet is a constant `false`.
- The Launchpad Mainnet flag is separate and needs a Mainnet program ID.
- Limit/DCA *create* routes now also check the switch on the server. Before this, only the UI hid them.

**Owner effect, confirmed.** The deploy log of `ea38f56` (run 48953333574) printed:

```text
Repository variable ENABLE_MAINNET is not set: Mainnet is DISABLED for this deploy (safe default).
Network selection -> Mainnet: DISABLED (default); Launchpad Mainnet: DISABLED (default)
```

So the variable was never set. Mainnet had been on only because of the `|| 'true'` fallback, and the live site is now
Devnet-only. To turn Mainnet trading back on, set the repository variable `ENABLE_MAINNET` to `true` and redeploy.
Recommendation: do that only after owner smoke test M1–M7.

## 3. Contracts and Trading Vault deployment

Re-read from Devnet and Mainnet RPC on 2026-12-12. No transaction was sent.

| Program | Devnet | programData slot | On-chain hash | Mainnet |
|---|---|---|---|---|
| Launchpad `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3` | executable | 532054462 | `d0587690…7162e4982` = verifiable build | absent |
| Trading Vault `5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg` | executable | 531945388 | `56bdf9fe…ea0f74a4` = stage C build (run 48810465167) | absent |

- **Upgrade authority (both programs):** `ddH2v1x2…`, a single Devnet key.
- **Program sources:** unchanged since these deploys.
- **Rust host tests at this commit:** 67 passed, 0 failed. They include the LiteSVM/Raydium CPMM suites and the proptest
  properties.

**Fund safety, reviewed in source:**

- **Vault.**
  - `withdraw` is owner-only, goes to the owner's ATA and is never blocked by pause or revoke.
  - The admin can only:
    - pause everything;
    - revoke an executor;
    - set a fee of at most 1 %, capped by the owner's accepted terms.
  - There is no admin path that moves user funds.
- **Launchpad.**
  - Claims are cumulative and bounded.
  - Refund and reclaim are one-time flags.
  - Sweep moves only surplus.
  - The treasury is fixed per sale at init.

**Documentation conflicts fixed:**

- `programs/README.md` said the Trading Vault was "not deployed anywhere". It is deployed on Devnet.
- `MAINNET_READINESS_REPORT.md` §1.5 and `AUDIT_PACKAGE.md` showed the old vault hash `0551b1f5…`.

## 4. Security and fund-safety findings in this audit

| ID | Severity | Finding | Status |
|---|---|---|---|
| FA-1 | High (config) | Mainnet enabled by default when the variable was missing | Fixed `ea38f56` |
| FA-2 | Medium | Limit/DCA order creation only hidden in the UI when Mainnet is off | Fixed `ea38f56` (server check) |
| FA-3 | Medium (UX, user funds not at risk) | Client treated on-chain failure or expiry as "still pending". A failed sale purchase showed a pending toast, and a failed multisig creation went on to register. Server-verified flows (tokens) were never marked done, but the user saw the wrong reason | Fixed `7649e4f`: only a timeout means pending; `TX_FAILED`/`TX_EXPIRED` show a translated reason |
| FA-4 | Low | `script-src 'unsafe-inline'` | Open, plan in `CSP_PLAN.md` (owner decision) |
| FA-5 | Info | Cron routes refuse every call when `SESSION_SECRET` is empty (fail closed) | Holds |
| FA-6 | Low (ops) | "Launchpad program (Devnet)" redeployed the Devnet program on *any* change under `programs/`, a README included. This is why the Launchpad programData slot (532054462, from the `6e33fa3` run) is newer than the documented upgrade, with identical bytes. The docs-only run on `36e044f` was cancelled before its build step, so nothing was deployed | Fixed: `!programs/**/*.md` path filter, guard test `tests/unit/workflow-guards.test.ts` |

Fund-safety principles re-checked:

- users sign every transaction (no auto-signing);
- transactions are simulated before signing;
- the fee payer is checked on server-built transactions;
- fee destinations are locked to the configured treasury;
- the support form rejects seed phrases.

## 5. Readiness by area

| Area | Verdict |
|---|---|
| A Website / platform | Ready for public use on Devnet. Ready for Mainnet after the owner checks (manual verification, WAF, backups) |
| B Token Creator | Devnet verified. Mainnet: GO after owner smoke test M1–M3 with a small amount |
| C Swaps / trading | Code ready. Mainnet: GO after owner smoke tests. Limit/DCA follow the Mainnet switch |
| D LP creation | Devnet verified. Mainnet pool for $OZRN: owner capital and approval |
| E Launchpad | **Must stay off on Mainnet**: audit, multisig, legal |
| F Trading Vault | **Must stay off on Mainnet**: audit, multisig |
| G Automated copy trading | **Must stay off on Mainnet** (hard-locked in code). Paper mode and Devnet available |
| H $OZRN launch | **Not started on Mainnet**: allocations, legal, audit, owner approval |
| I Financial dashboard / treasury | Ready (admin only) |
| J Infrastructure | Partly ready: monitoring is up. Alerts channels, backups restore, WAF and own domain are owner items |

## 6. Owner actions (each needs your approval or your accounts)

1. Decide on Mainnet trading: set the GitHub variable `ENABLE_MAINNET` to `true` (on) or leave it unset (off).
2. Run the Mainnet smoke tests M1–M7 with a small amount from your own wallet (`MAINNET_DEPLOYMENT.md`).
3. Neon: confirm backup retention and rehearse a restore to a branch.
4. Cloudflare WAF rate-limit rule for `/api/*`.
5. Telegram/Resend secrets for alerts; a domain for email.
6. Move the admin wallet to a hardware wallet. Create a Squads 2-of-3 on separate hardware wallets.
7. Send `AUDIT_PACKAGE.md` to an independent auditor and get quotes.
8. Legal review; set `LEGAL_ENTITY_*`, `SUPPORT_EMAIL`, `SECURITY_EMAIL`.
9. Manual checks in `MANUAL_VERIFICATION.md`: Google, Phantom mobile, push on a phone.
10. Optional: a chart data key (Birdeye) to avoid shared rate limits.

Costs are in `docs/COSTS.md` §7.

## 7. Test results at this audit (run locally, real numbers)

| Suite | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | clean |
| ESLint (whole repo) | 0 errors, 3 warnings |
| i18n checker | 3,302 keys, 0 problems |
| Vitest (with Postgres) | 428 passed, 1 skipped; run three times, all green. Plus 2 workflow-guard tests |
| Playwright e2e, Chromium desktop, production build | 151 passed, 0 failed |
| Rust (`cargo test`, both programs, incl. LiteSVM CPMM and proptest) | 67 passed, 0 failed |
| `next build` | success |
| `npm audit --omit=dev` | 0 critical, 0 high, 7 moderate |
| Secret patterns (private keys, keypair arrays, cloud keys) in tracked files | 0 matches |

Firefox and WebKit run in CI ("Browser matrix"). See the CI links in the final report.
