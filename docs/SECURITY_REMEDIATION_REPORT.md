# Security remediation report

2026-12-24, updated 2026-12-25. The checked code is live since 2026-12-25 00:29 UTC (build `0c4dd2bd1573`). The live answers below were read on `d277ac3`. This is an **internal** review by the
development assistant. It is not an independent audit; one is still required before Mainnet (H-4).

## Result

No way was found to read or change another person's data, to reach an administrator function without the right, or to make the
server move a user's funds. That is the result of the checks below, not a proof that no fault exists. No open finding is
critical for the Devnet site. Eight points stay open; most need the owner's account.

## What was checked, and how

| Area | Check | Result |
|---|---|---|
| Sign-in | Code review and tests: one-time number is used up before the signature is checked; expiry, replay, a changed text and a foreign address are refused | Holds |
| Sessions | Cookie is httpOnly, Secure, SameSite=Lax; the database stores only a hash; other sessions can be ended | Holds |
| Administrator rights | All 55 administrator handlers check a named permission in the code. Live: 27 administrator read addresses answer 401 when signed out | Holds. Live writes were not tried, on purpose |
| Second factor for administrators | Live; the owner uses it since 2026-12-24 | Active |
| Every writing handler | All 103 called with an empty body, signed out, on a local production build | 0 server errors. Those that do not ask for sign-in are public by design and check their input |
| Requests from other sites | The same 103 with a foreign origin; live: 403 | Refused, except the browser's security reports and the signed webhook, both by design |
| Database access | Queries use the signed-in user's id; no hand-built SQL in the site's code | Holds. The database has no row rules of its own: the application is the only guard |
| Mixing users under load | 240 simultaneous requests of 4 users on the real Worker build | 0 answers with another user's data |
| Request limits | Inside the app per address or user; 67 of 103 writing handlers (own data of a signed-in user, administrators) have no limit of their own | Open: M-6 |
| Secrets | Search of the code, the whole git history and the browser files; GitHub secret scanning with push protection is on. No secret value was read or shown | None found |
| Live headers | HSTS, content policy, no framing, no sniffing, referrer and permission rules | Present; inline scripts still allowed (M-5) |
| Dependencies | Scan 51673964971 | npm: 0 critical, 0 high, 5 moderate. Rust: no vulnerability outside 13 reviewed ones; 18 notices, 3 withdrawn versions |
| Backup and restore | Real run 51679947747 | 68 tables, 778 of 778 rows restored into an empty database; encrypted copy can be decrypted; kept 30 days |
| Deploy | Types, lint, texts and unit tests must pass before the database change and the deploy; a live check follows | Holds. A deploy starts with any push to the live branch: see GH-1 |
| Errors | Unknown errors give a neutral text and a request number, no internals | Holds (0 stack traces in the probe) |
| Mainnet | Live answer: `mainnetEnabled: false`; `ENABLE_MAINNET` is not set | Off |

## Remediation

| ID | Severity | Point | State | Next step | Who |
|---|---|---|---|---|---|
| GH-1 | P2 | Live branch can be force-pushed or deleted, and every push deploys | Open | Branch rule for `claude/ozran-build` | Owner, 2 minutes |
| M-6 | P2 | No limits before a request reaches the app; a flood would use up the free allowance | Open | One rate rule for `/api/*` in Cloudflare. It may need the own domain first; not checked | Owner |
| BUG-036 | P2 | Signed-in requests fail in groups (availability, not a leak) | Deployed 2026-12-25 | Watch the logs | - |
| BUG-037 | P2 | One refused download could lose a nightly backup | On the live branch since 2026-12-25, proven with a real run | Watch the next scheduled backup | - |
| M-5 | P3 | `script-src 'unsafe-inline'` | Open; reports are collected | Enforce Trusted Types ([CSP_PLAN.md](CSP_PLAN.md)) | Later release |
| GH-2 | P3 | GitHub's dependency alerts are off; the weekly scan covers it in part | Open | Switch on | Owner |
| CI-1 | P4 | 8 workflows do not name their GitHub rights, and actions are pinned by version name. The deploy log shows the default is read-only, so nothing is exposed today | Open | Name the rights; pin the two third-party Rust actions by commit | Later release |
| S-5, L-1 | P4 | Dependency notices above | Open, not reachable or tooling only | With the web3 and Anchor updates | Before the audit |

Remediated and live since 2026-12-23: second factor and recovery codes for administrators, crafted addresses and equal
first requests no longer give server errors (BUG-033), an alert is tried again (BUG-028), backups run and are restore-tested (BUG-009).

## Before Mainnet

1. **H-4:** independent audit of both programs and of the server's copy-trading executor. [AUDIT_PACKAGE.md](AUDIT_PACKAGE.md) is ready.
2. **H-3:** move the right to replace the programs from one key to a multisig.
3. **H-2:** administrator and fee settings on a hardware wallet.
4. **LP-2:** fix the platform treasury inside the program, in the version that is audited.

Nothing in this work touched keys, authorities, treasury addresses, the production database or production settings.

## Not checked

Rights and settings inside the Cloudflare, Neon, Telegram and Google accounts; the owner's devices; an attack with real volume
(no load tests on production); the wallets' own apps.
