# PUBLIC BETA READINESS REPORT

- **Date:** 2026-12-17 (UTC 02:00–04:50)
- **Site:** https://ozran.nova-eb45ca.workers.dev, live build `8e0ca9331887`. No deploy was made during this work.
- **Network:** Solana Devnet only (`mainnetEnabled: false` on `/api/health`).
- **Test wallets:** `qa-user-1` (`DhL5u1SN…pNsg`, funded by the owner with 5 Devnet SOL) and `qa-user-2`.
- **Constraints kept:** no new features, no purchase, no DNS change, no Mainnet action, no production release.
  No secret was read or printed.
- **Detailed bugs:** `docs/BUG_TRACKER.md`.

## Verdict

**Not ready to invite test users yet.**

The features themselves work on Devnet: tokens, curves, trades, on-chain evidence, auth and security checks all pass.
But the live site fails **25–60% of requests** with Cloudflare error 1102 (CPU limit of the Workers Free plan).
This happens even when the site is idle, even on `/api/health`, and during sign-in.

Testers would hit "Error 1102 / Worker exceeded resource limits" pages on most visits. Sign-in often needs several
attempts. Trade buttons can stay disabled because the balance read failed. The feedback they give would be about the
outage, not the product.

**What unblocks it:** one owner decision, the Cloudflare Workers Paid plan (USD 5/month, see BUG-002). After that:
1. Re-run the load and tail checks below.
2. Fix BUG-005 (Medium).
3. Invite a small first group.

## 1. Feature status

Statuses: ✅ successful · 🟡 partial · ❌ broken · 🔌 needs an external service or the owner · ⬜ untested.
Every live row was affected by BUG-002 (intermittent 1102). "✅" means the feature worked when the request got through.

| # | Feature | Status | Evidence |
|---|---|---|---|
| 1 | Site availability / hosting | ❌ | Idle site: 15 of 30 `/api/health` calls answered 1102. Tail 49976486521: 13 of 25 `exceededCpu`, CPU p50 10 ms. Mixed load 48.7% (tail 49972001516). |
| 2 | Wallet sign-in (SIWS) and sign-out | 🟡 | Works after retries: 22/26 signed-in API checks passed on live, and the 4 failures were mistakes in my QA script (re-run 6/7, the last one also my input). Challenge answered 1102 3–5 times in a row before success. Earlier: 16/16 sign-in script after the BUG-002 deploy. |
| 3 | Token Creator, SPL | 🟡 | QAB1 mint `DUq8wJANm4EH5XWiVCNPZ7QR1PXvceBzNKYuLj1NvkJg`, signature `3N7NAqsi…oTaW1` (slot 533926556, 0.05 SOL fee to treasury). QAB2 mint `CVpPfiAZZSS4nFWKzu5WTz2cGHvuFdoxgQf6aE8G7yDG`, signature `3mjBXuDL…MqkucE`. Both were recorded only after QA posted the page's submit call (BUG-005). |
| 4 | Token Creator, Token-2022 (full UI path) | ✅ | QAB3 mint `eaHReSER4QdEur3xd8iaUXcaYpxQM6vLTxRjXsHbNAV`, signature `BHnpwe3B…kGEWXds`. Created, submitted by the page, listed in My Tokens, in 6 s. |
| 5 | Token management | ✅ | On QAB3: mint +500 (supply 1,000,500 on chain), revoke freeze (`freezeAuthority null`), metadata description edit served by the metadata API. On QAB2: revoke mint and freeze. |
| 6 | Fee receipts / Transaction Center | 🟡 | Receipts and entries present for all 3 tokens; `/api/me/transactions` 200 (11 items). One creation is listed twice (minor). |
| 7 | Bonding curve: create (wizard) | ✅ | Curve `CZfxySAQgs22r3TNk7sVXLtwwE22NqP5BiuHseVe4FKd`, signature `29YEwKPK…Jz3wqE` (CreateCurve, err null). The wizard correctly requires mint and freeze revoked. Shows the raw key `curves.create.fees` (BUG-007). |
| 8 | Bonding curve: buy (UI) | ✅ | 0.1 SOL → 81.06K QAB2, progress 20%, in recent trades and the trades API (signature `33WLNoSc…`). Wallet holds 342,636.89 QAB2 on chain. |
| 9 | Bonding curve: sell (UI) | 🟡 | Not completed on live: the page answered 1102 five times in a row, and once loaded, the sell presets stayed disabled because the browser balance read via `/api/rpc/devnet` failed (BUG-002; the balance hook does not retry). Sell is proven on chain by the evidence run below. |
| 10 | Curve program: graduation, Raydium CPMM migration, LP burn/lock, vesting, protection caps | ✅ | devnet-evidence `curve` run 49968320377: 29 PASS. |
| 11 | Launchpad sale (fixed-price sale program) | ✅ | devnet-evidence `launchpad` run 49969811801: success, 30 PASS (contributions, caps, finalize, claims, sweep limits, attacker refusals). |
| 12 | Token program evidence | ✅ | devnet-evidence `token` run 49916120727: 102 PASS (earlier in this QA phase). |
| 13 | Copy-trade executor (Devnet) | 🟡 | Run 49968342843 failed only because the evidence script's 0.3 SOL pool is below the 0.5 SOL safety screen, which skipped the buy as designed (BUG-006, test script). `copy-trade/follows` API 200. Paper mode not exercised live. |
| 14 | Swap quote (Jupiter, Mainnet data, read-only) | ✅ | `/api/trade/quote` 0.01 SOL → 0.555243 USDC; needed 3+ attempts (1102). No swap was signed. |
| 15 | DCA / limit orders | 🟡 | Order list APIs 200. Creating orders not tested: Jupiter orders are Mainnet-only, and Mainnet is off. |
| 16 | Market data / prices | 🟡 | Tokens list 200 (25 items); real SOL price ~$55; chart 8 of 8 attempts 1102; trending alternates 200 / 500 / 1102 (BUG-008). |
| 17 | Scanners (token, wallet) | ✅ | Wallet scanner and Devnet token scanner answered (beta harness run 1; earlier scanner check of the evidence mint). |
| 18 | Trust Score / similar tokens | ✅ | Score 15, "high risk" for a fresh Devnet token; similar-tokens 200. |
| 19 | Portfolio | ✅ | `/api/portfolio?network=devnet` 200, lists the QA wallet's positions (QAB3 …). Risk endpoint validates input (400 on my malformed body); full risk run not repeated. |
| 20 | Watchlists | ✅ | Add → visible → remove → gone, all 200. |
| 21 | Notifications, price alerts, watched wallets | ✅ | All list APIs 200 for the signed-in user. Push delivery to a real device: ⬜. |
| 22 | Support tickets | ✅ | List API 200 (ticket creation not repeated, to keep production data clean). |
| 23 | Profile, settings, sessions, login history, referrals | ✅ | All `/api/me/*` 200. |
| 24 | Creator Studio | ✅ | `/api/me/creator` 200; tokens listed. |
| 25 | Developer API: keys, webhooks, OpenAPI | ✅ | `/api/me/api-keys` and `/api/me/webhooks` 200. Earlier live security script 23/23 (key create/use/revoke, Bearer-only `/api/v1`, webhook URL policy, rate limit 10/h). `openapi.json` served. |
| 26 | Admin tools | 🔌 | Access control works (normal user → 403 on `/api/admin/revenue`; admin role creation refused). The admin functions themselves need the owner's admin wallet and were not run. |
| 27 | Projects, platform stats, governance; Launch Simulator | 🟡 | Projects and platform stats 200 in beta harness run 1; governance 200 in the BUG-002 load samples. Simulator API answered 405 to my harness request (method/shape not resolved): ⬜. |
| 28 | Phantom: desktop | 🟡 | Live UI flows (token create, curve create and buy) used a Wallet Standard wallet named "Phantom" that signs with the QA key; the site's connect, sign-message and sign-transaction paths worked. E2E suites cover the Wallet Standard and deeplink flows (Chromium, Firefox, WebKit; browser matrix green on 8e0ca93). The real Phantom extension: ⬜ (needs a person). |
| 29 | Phantom: mobile | 🔌 | The deeplink and in-app-browser flows are covered by e2e with a fake Phantom. A real phone is needed: owner or testers. |
| 30 | Six locales | 🟡 | i18n checker 4,320 keys, 0 problems; one key used in code is missing (BUG-007). A full live crawl of 6 locales × desktop/mobile was not repeated this time, because 1102 makes a crawl unreliable. Last full crawl: earlier QA phase. |
| 31 | Database backup | 🔌 | Scheduled workflow fails every day: `PRODUCTION_DATABASE_URL` and `BACKUP_PASSPHRASE` secrets are not set (owner). Local drill with the same script passed: dump → restore into a scratch DB (64 tables, 12,558 rows, same latest migration) → AES-256 encrypt → decrypt check, in 20 s. |
| 32 | Database restore of production | 🔌 | Not attempted: needs owner approval (forbidden without it) and the secrets above. |
| 33 | Uptime monitor | ✅ | Scheduled run 02:18 UTC success. It samples too rarely to show the 1102 rate. |

## 2. Error 1102 and CPU monitoring

| When (UTC) | Traffic | 1102 rate | Tail (Cloudflare CPU) |
|---|---|---|---|
| 2026-12-16 23:10 (right after the BUG-002 deploy) | QA mixed load | 0 / 445 | 0 `exceededCpu` (run 49929148919) |
| 2026-12-17 ~03:50 | One user, a page every 3 s | 25–40% | — |
| ~04:00 | Mixed load 300 s | 48.7% | 106 of 219 (run 49972001516); cold starts p90 50–322 ms, max 843 ms |
| ~04:10 | Mixed load 150 s | 24.1% | 41 (run 49972892312); BUG-008 500s seen |
| 04:31–04:34 | **Only one `/api/health` every 5 s** | **50%** | 13 of 25 (run 49976486521); CPU p50 10 ms, max 15 ms |

**Reading:**
- `/api/health` does no I/O, so 10 ms is the fixed cost of every request in this app on Workers.
- The Free plan limit is 10 ms. Short overruns are tolerated, then enforced, which explains the clean result right
  after the deploy.
- This cannot be fixed by tuning one route.

## 3. Remaining issues by severity

| Severity | ID | Issue | Who / what fixes it |
|---|---|---|---|
| Critical | BUG-002 | 1102 on 25–60% of requests (Free-plan CPU limit) | **Owner:** Workers Paid (USD 5/month). Alternative: large CPU-reduction work, result uncertain. |
| Medium | BUG-008 | 500s from a shared in-flight promise when a request is killed | Disappears with BUG-002; optional small hardening in `cached()`. |
| Medium | BUG-005 | Token on chain but unrecorded if the tab closes after signing | Code fix (local resubmit). Needs approval as a change; it is a fix, not a feature. |
| Medium | — | Production backups not running; restore unproven on real data | **Owner:** set `PRODUCTION_DATABASE_URL` and `BACKUP_PASSPHRASE` secrets. |
| Low | — | Curve trade panel does not retry a failed balance read (sell stays disabled) | Small code fix; mostly hidden once BUG-002 is fixed. |
| Low | BUG-007 | Missing `curves.create.fees` text in 6 locales | Add the key. Optionally make the checker scan code for keys. |
| Low | — | One creation listed twice in the Transaction Center | Code fix. |
| Low (test) | BUG-006 | Executor evidence script pool below the safety screen | Test script: seed ≥ 0.5 SOL and wait out the pool age. |
| Needs people | — | Real Phantom on desktop and phones; admin functions with the owner wallet | Owner or invited testers after BUG-002. |

## 4. Roadmap update

Changed on branch `claude/live-qa` (not deployed; it reaches the live `/roadmap` page with the next approved release).
Reviewed date set to 2026-12-17; texts updated in all 6 locales; roadmap unit tests 4/4, i18n checker 0 problems.

| Item | Change |
|---|---|
| foundation | completed → **partial**. Remaining: Free-plan CPU limit causes 25–50% 1102 failures; needs Workers Paid. |
| tokenCreator | completed → **partial**. Remaining: no recovery when the tab closes after signing (BUG-005). |
| backups | Stays **blocked**. "Done" text now mentions the passing local backup/restore/decrypt drill. |

The other items already matched the evidence, so they were left unchanged.

## 5. What the owner needs to decide or do

1. **Workers Paid plan** (purchase, USD 5/month). This is the blocker for inviting testers.
2. Set the two backup secrets in GitHub → Settings → Secrets and variables → Actions:
   `PRODUCTION_DATABASE_URL` and `BACKUP_PASSPHRASE` (at least 24 characters).
3. Approve a small fix release (BUG-005, BUG-007, the balance retry, BUG-008 hardening) when you want it. Nothing is
   deployed without your approval.
4. After 1: QA re-runs the load test and tail. If 1102 stays at 0, invite a small group with real Phantom
   (desktop and mobile).
