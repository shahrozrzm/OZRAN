# Remaining issues — 2026-12-12

Open after the QA task. Each item either needs the owner (a decision, an account or a payment), needs an external party, or is a low-priority improvement. Nothing here was hidden or disabled to make the project look healthy.

## Needs an owner decision before any change (ownership, fund destinations, financial policy)

| ID | Severity | Item | Options / what is needed |
|---|---|---|---|
| LP-2 | Low (revenue) | Bonding-curve `platform_treasury` is chosen by the curve creator | **Decided 2026-12-12 (options 2 + 3, owner delegated):** such curves are hidden from listings, ranking and sponsored slots; their page keeps the warning. Still recommended before Mainnet: hard-code the treasury in the program (option 1) in the audited version |
| H-2 | High (ops) | Admin and fee settings controlled by one hot browser wallet | Move `ADMIN_WALLETS` to a hardware wallet |
| H-3 | High (before Mainnet programs) | Program upgrade authority is a single key | Transfer to a Squads multisig (rehearsed on Devnet, `SQUADS_OWNER_REHEARSAL.md`) |
| M-4 / LP-3 | Medium | Mainnet treasury holds 0 SOL, so small swap fees are skipped and curve platform fees would stay in the curve vault | Owner sends about 0.002 SOL to the treasury (only when Mainnet is approved) |
| — | — | Final $OZRN token allocations | Waiting for explicit owner approval (standing instruction) |

## Needs an external party or account

| ID | Severity | Item | Action |
|---|---|---|---|
| H-4 | High | No independent audit of the programs and server executor | Send `AUDIT_PACKAGE.md` to an audit firm |
| M-5 / S-4 | Medium | CSP allows `'unsafe-inline'` scripts | Decide enforcement after the Trusted Types report period (`CSP_PLAN.md`) |
| M-6 | Medium | No Cloudflare WAF rate-limit rules | Add rules for `/api/*` in the Cloudflare dashboard |
| M-7 | Medium | **Restore rehearsed 2026-12-12: works** (`EVIDENCE.md`). But retention is **6 hours (Free plan)** — a problem noticed later cannot be undone in Neon | **Daily encrypted off-site copy added** (`db-backup.yml`, 30 days, restore-tested on every run). Needs the owner to set the `BACKUP_PASSPHRASE` secret; then run it once (`OPERATIONS.md` §3) |
| M-2 | Medium (partly done) | No email alerting for server errors | Needs a domain for Resend |
| L-4 | Low | No own domain (`*.workers.dev`) | Buy a domain |
| L-3 | Low | S3 driver never run against a real bucket | Only if S3 is chosen |
| — | — | Real phone wallets (Phantom/Solflare apps), hardware wallets, screen readers | Manual check on real devices (`MANUAL_VERIFICATION.md`) |
| — | — | LP release after a real one-day lock on Devnet | Rust test covers it; a Devnet run needs a one-day wait |

## Low-priority improvements (no fund risk)

| ID | Severity | Item | Note |
|---|---|---|---|
| U-1 | **Fixed on `claude/master-overhaul`** | Curve buy panel now counts the network fee and, on a first buy, the deposits for the position and the token account | Unit test; not deployed |
| S-5 | Low | 7 moderate npm advisories via `@solana/web3.js` 1.x → `jayson` → `stream-json` | Code path unused; fix needs web3.js 2.x/3.x migration |
| L-1 | Low | Rust advisories in test/client tooling | Bump with Anchor/Solana |
| L-6 | Accepted | OZRAN swap fee can be skipped by building a pool trade manually | Revenue only |
| — | Low | Largest JS chunk 99 KB gzip (wallet libraries) | Shrinks with the web3.js migration |
| — | Info | Production performance not measured under real traffic | Use Cloudflare analytics |

## Mainnet

Mainnet stays **disabled** in production (deploy log: "Mainnet enabled: false · Launchpad Mainnet: false"). This task did not deploy, upgrade or call any Mainnet program, did not create the $OZRN token or any pool, and moved no funds.
