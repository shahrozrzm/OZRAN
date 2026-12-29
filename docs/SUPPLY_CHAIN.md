# Supply chain, secrets and ledger integrity

Reviewed 2026-12-11. CI: `.github/workflows/security-scans.yml` runs on dependency changes, weekly, and on demand.

## 1. Secret scan of tracked files

`scripts/scan-secrets.ts` checks every git-tracked text file for:

- Solana keypair JSON arrays (64 bytes) and base58 strings that **decode to a valid ed25519 keypair** (signatures,
  which are also 64 bytes, are not flagged);
- PEM private-key blocks;
- BIP39 seed phrases: a 12-word window with at least 11 distinct wordlist words. Published BIP39 test vectors are
  excluded.

Last local run: 753 files scanned, 0 flagged. The test is `tests/unit/scan-secrets.test.ts`. The same detector logic
also protects support tickets: `src/lib/support/secrets.ts` refuses a message that contains a seed phrase or a key.

## 2. npm (production dependencies)

`npm audit --omit=dev` currently reports **7 moderate, 0 high, 0 critical** findings. All 7 come through one chain:
`@solana/web3.js` → `jayson` → `stream-json`.

**Not reachable.** web3.js imports `jayson/lib/client/browser`, and that module uses only `generateRequest`. It never
loads `jayson/lib/utils.js`, the only module that requires `stream-json`.

CI fails on **high or critical**. Moderate findings are tracked here. `npm audit fix --force` is not used, because it
would install a breaking web3.js major version.

## 3. Rust (on-chain programs and tests)

`cargo audit` passes with 21 allowed warnings. These are "unmaintained" and "unsound" notices for `bincode`,
`libsecp256k1`, `rand`, `derivative`, `paste` and similar crates in the Solana/Anchor tree.

13 vulnerability IDs are ignored in `.cargo/audit.toml`, each with its reason:

| Crate | Why it is not exploitable in the programs |
|---|---|
| curve25519-dalek (2) | AVX-512 backend and timing issues on host CPUs; SBF has no AVX-512, and the programs do no secret-scalar math |
| ed25519-dalek | signing oracle; the programs never sign |
| rustls / rustls-webpki / webpki-roots (7) | TLS stacks used by client and test tooling; not in the program binaries |
| serde_json (3) | the programs parse no JSON from users |

Ignoring them makes CI fail on any **new** advisory. `Cargo.lock` is deliberately **not** updated now: the Devnet
programs were built reproducibly from this lockfile, and changing it would break that link.

**Before Mainnet (required):** upgrade to the Anchor/Solana release that drops these crates, rebuild verifiably,
re-run every program test, and have the independent auditors review the final lockfile.

## 4. Revenue-ledger reconciliation and idempotency

- **Idempotency.**
  - `FeeReceipt` is unique on `(signature, network, feeKey)`, and on `creationId` for token creation.
  - `TradingHistory.signature` is unique, and `Transaction` is unique on `(signature, network)`.
  - Every writer uses `upsert` with `update: {}`. Recording the same transaction twice never creates a second receipt
    or changes the first one.
- **Reconciliation.**
  - `GET /api/admin/reconcile?network=devnet&days=7&limit=50` requires `admin.reports.view` and is rate-limited.
  - It re-reads each recent receipt's transaction from RPC, then checks four things: the transaction succeeded, the
    fee payer is the recorded wallet, and the lamports moved payer → treasury equal the recorded amount.
  - Each receipt gets one result: `match`, `mismatch`, `payer_mismatch`, `failed` or `missing`. `missing` covers both
    a pruned transaction and an RPC error, so re-run it before investigating.
  - The endpoint is read-only. Any discrepancy is written to the audit log as `finance.reconcile.discrepancy`.
  - The matcher is pure: `src/lib/finance/reconcile.ts`, tested in `tests/unit/reconcile.test.ts`.
- **Tamper evidence.**
  - The audit log is hash-chained, and DELETE and TRUNCATE are refused by trigger.
  - The monitor verifies the chain every hour (`docs/INCIDENT_RESPONSE.md`).
  - Expenses can be voided but are never deleted.

## 5. Backups (owner action)

Automated backups need a storage location and a production database credential. The platform does not create
either itself, because that may be a paid service and needs the owner's secret.

- **Neon:** point-in-time restore is part of the plan (check the retention window of your tier).
- **Extra logical backup:** a GitHub Actions job that runs
  `pg_dump "$PRODUCTION_DATABASE_URL" | gzip` and uploads the result to storage the owner chooses (for example an R2
  bucket). It needs that storage's credentials as GitHub secrets, set by the owner.
- **Restore drill:** restore into a scratch Neon branch, then run `npx prisma migrate status` and the audit-chain
  verify (`POST /api/admin/audit/verify`) against it.
