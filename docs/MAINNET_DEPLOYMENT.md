# Mainnet deployment procedure

> This is a checklist for the **owner** to run. The assistant never deploys to mainnet and never moves real funds.
> Each step lists the evidence that must exist before moving on. If a step's evidence is missing, stop.
> Rehearse every step on devnet first; the devnet rehearsal is the evidence for the mainnet step.

Scope:
- the web app's mainnet features (token creation with the 0.05 SOL fee, swap, limit orders, DCA, Squads vaults);
- the `ozran-launchpad` program.

The trading vault (copy-trading automation) has its own gate in `docs/TRADING_VAULT_DESIGN.md` §10 and is **not**
covered here.

## 0. What is ready to be opened

*Update 2026-12-25:* nothing is open on Mainnet. `ENABLE_MAINNET` is not set, and once it is, each service still opens on its
own through `MAINNET_SERVICES` (`ENVIRONMENT.md`). "Enabled" below means: built, and opened by naming the service.

| Feature | Mainnet status today | Evidence still missing |
|---|---|---|
| Token creation (SPL, Token-2022) + 0.05 SOL fee | Enabled in the app | A paid mainnet creation by a non-treasury wallet, with the fee transfer and `FeeReceipt` row (`docs/EVIDENCE.md` M5) |
| Mint additional supply | Enabled | One mainnet mint-more by the token's authority (not yet in the register; add as M6) |
| Swap with platform fee | Enabled | Two small swaps showing the 0.3 % fee transfer to the treasury (M1, M2) |
| Limit order / DCA | Enabled | One created and cancelled order of each (M3, M4) |
| Launchpad sales | **Disabled** (`LAUNCHPAD_MAINNET=false`) | Everything in sections 1–6 below |
| Automated copy-trading buys (Swig) | **Refused in code** (`MAINNET_AUTOMATION_ALLOWED = false` in `src/lib/swig/config.ts`) | Devnet run with real signatures; audit of the executor service; legal review; a reviewed commit flipping the constant; then one small mainnet buy (M7) with `COPY_AUTOMATION_NETWORKS` including `mainnet` |
| Automated buys **and sells** (trading vault, 5b) | **Not deployed on mainnet** (`VAULT_DEPLOYMENTS` has devnet only; the deploy workflow is devnet-only) and refused in code like 5a | Independent audit of `programs/ozran-trading-vault`; a Jupiter CPI route and mainnet-fork test; legal review; Squads multisig as upgrade authority and config admin; a reviewed commit adding the mainnet deployment |

Since 2026-12-10 the platform treasury (`PLATFORM_FEE_TREASURY`) is `DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5`.
It holds 0 SOL on mainnet. Send it about 0.002–0.01 SOL so that fee transfers into it are rent-exempt; until then, swap
fees under the network's minimum balance are skipped. OZRAN asks the network for that minimum (read 2026-12-25: 329,600
lamports; it was 890,880 when this guide was first written).

> **Open (H-1 in `docs/MAINNET_READINESS_REPORT.md`):** the fee row `trading_bps:mainnet` still points at the old
> wallet `Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o` (production diagnostics run 48525218043). Change it in
> Admin → Fees, or delete that row so the all-networks row (DrQA) applies.

## 1. Audit sign-off (launchpad)

1. Freeze a commit: tag it, e.g. `launchpad-audit-1`.
2. Give the auditor:
   - `programs/ozran-launchpad`;
   - `programs/README.md`;
   - the issue list L1–L9 in `docs/PRODUCTION_PLAN.md`;
   - the test commands.
3. Fix the findings. Each fix is a separate commit with a test, and the auditor re-reviews it.

**Evidence:** a final report naming the **exact commit** it covers, with every critical, high and medium finding
resolved or explicitly accepted by the owner in writing.

## 2. Reproducible build

1. Build the audited commit with `solana-verify build` (Docker, pinned toolchain).
2. Record the executable hash.
3. After deployment (step 4), run `solana-verify verify-from-repo` against the mainnet program and publish the result.
   Optionally upload it to the OtterSec verification API so explorers show "verified".

**Evidence:** the hash of the audited commit equals the hash of the on-chain program.

> Done (2026-12-09): the mainnet workflow builds with `solana-verify build`, using the toolchain pinned in `Cargo.toml`
> (`[workspace.metadata.cli] solana = "3.1.14"`). After deploying it fails if the on-chain hash differs from the build.
> The manual **Launchpad verifiable build** workflow produces the same hash for any commit without deploying. For commit
> `8558c51` it produced `ef90e701ca49b194be812394e29c2b961f954a48357922c0e77d6f1dd70ccc81` (run 48336401953). Give the
> auditor the hash of the commit they sign off.

## 3. Upgrade authority (issue L1)

1. Create a Squads v4 multisig for the upgrade authority:
   - at least 2-of-3;
   - keys on separate hardware wallets, held by different people;
   - a time lock of at least 24 h.
2. Rehearse on devnet:
   - move the devnet program's upgrade authority to a devnet multisig;
   - do one upgrade through a proposal.
3. Decide whether the program will later become **immutable** (`--final`). That gives the strongest guarantee, but no
   bug fixes are possible afterwards.

**Evidence:** a devnet upgrade executed through the multisig, with the transaction signatures.

### 3a. Squads migration plan (prepared 2026-12-10, not executed)

Nothing below has been done. Each step that changes an authority is **irreversible in practice** and needs the
owner's written approval first.

**Signers and threshold**

| Role | Holder | Device |
|---|---|---|
| Signer 1 | Owner | Hardware wallet A (Ledger/Keystone), kept at home |
| Signer 2 | Second trusted person (co-founder or lawyer) | Hardware wallet B, different location |
| Signer 3 | Backup / recovery | Hardware wallet C, sealed in a safe; seed on metal plate, never digital |

- Threshold **2-of-3**: one lost or stolen key cannot upgrade or block upgrades.
- Time lock **24 h** on the vault, so a malicious proposal is visible before it executes.
- Separate multisigs (or at least separate vaults) for: program upgrade authority, launchpad `config.admin`/guardian,
  trading-vault config admin, and the fee treasury.

**Steps (devnet rehearsal first, R-5)**

> An automated version of these steps (throwaway program, throwaway member keys, 20 s time lock) passed on Devnet on
> 2026-12-11: `.github/workflows/squads-devnet-rehearsal.yml`, evidence in `docs/EVIDENCE.md`. It proves the flow; the
> owner still rehearses it with the real hardware wallets below.

1. Create the multisig in the Squads app on devnet with the 3 signers above. Record its address and vault PDA.
2. Transfer the devnet upgrade authority of both programs from `ddH2v1x2…` to the vault PDA
   (`solana program set-upgrade-authority <PROGRAM> --new-upgrade-authority <VAULT_PDA> --skip-new-upgrade-authority-signer-check`,
   signed by the current key **on the owner's machine**, never in CI).
3. Upload a new buffer (`solana program write-buffer`), set the buffer authority to the vault, create an upgrade
   proposal in Squads, approve with 2 signers, wait for the time lock, execute.
4. Run the verifiable build check; record all signatures in `docs/EVIDENCE.md`.
5. Repeat for mainnet only after the audit (section 1), with the same signers.

**Recovery**

- One signer lost: the other two add a new member and remove the lost one (config proposal, 2-of-3).
- Two signers lost: authority is unrecoverable; the program stays as it is. This is why signer 3 is sealed offline.
- A signer compromised: immediately remove it with the other two; if the time lock catches a malicious proposal,
  reject it and rotate.
- Emergency: launchpad `set_paused` (guardian) and vault `admin_set_paused_all` / `admin_revoke` (config admin) stop new actions without an upgrade; users can always `withdraw` from their own vault.

## 4. Deploy

1. Create a **new** wallet used only for the mainnet deployment and fund it with about 4 SOL. Most of this is program
   rent, recoverable only by closing the program.
2. Add the repository secret `LAUNCHPAD_MAINNET_DEPLOYER_KEYPAIR`. Never paste it in chat, and never reuse the devnet
   deployer.
3. GitHub → Settings → Environments → `mainnet`: require a reviewer (you) before the job runs.
4. Actions → **Launchpad program (Mainnet)** → Run workflow:
   - type `DEPLOY TO MAINNET`;
   - put the Squads vault from step 3 as the upgrade authority.
5. Check the job output for:
   - program ID `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3`;
   - upgrade authority = the Squads vault;
   - data length.

**Evidence:** `solana program show 9Zi8…XMW3 --url mainnet-beta` shows the multisig as authority, and step 2's
verification passes.

**Rollback:** with the multisig, propose an upgrade back to the previous audited build. No deployed program can be
"undeployed" while sales hold funds, so step 6 starts small.

## 5. Turn the feature on

1. Set the repository variable `LAUNCHPAD_MAINNET=true`.
2. The next push, or a manual run of **Deploy to Cloudflare**, rebuilds the site. The Checks step must pass.

**Rollback:** set `LAUNCHPAD_MAINNET=false` and redeploy. The app stops offering new mainnet sales. Existing sales stay
on-chain, and users can still refund or claim through any client, because the program does not depend on the app.

## 6. Smoke test with small amounts

Use a fresh token with no freeze authority and wallets you control. Keep caps tiny, for example a 0.05 SOL hard cap.

1. **Successful sale:**
   - create the sale;
   - contribute from two wallets;
   - finalize;
   - claim the TGE part;
   - sweep;
   - close a fully claimed record.
2. **Failed sale:**
   - create a sale and contribute below the soft cap;
   - let it end;
   - refund;
   - reclaim the deposit;
   - close the record.
3. **Guardian:** run a sale with a guardian; pause and resume it; confirm that refunds work while it is paused.
4. Record every signature in `docs/EVIDENCE.md` and check each one with `npx tsx scripts/inspect-tx.mts <sig>`.

**Evidence:** every step confirmed on-chain, with balances matching expectations to the base unit.

## 7. Monitoring

Set these up before announcing:
- alerts on program errors (an RPC log subscription or a Helius webhook on the program ID);
- treasury balance and fee receipts (the admin revenue tab);
- failed transactions in the app's audit log.

Know who can act at 3 a.m.: the multisig holders.

## 8. Announcement and limits

- Publish:
  - the audit report;
  - the verified build hash;
  - the multisig address and its members' roles (not their keys);
  - the known limitations: no Token-2022 sale tokens, a freeze authority must be revoked, and sales from the first
    devnet version are unreadable.
- Start with an allowlist of approved projects (the app already requires admin approval). Raise limits only with data.

## Never

- Never deploy to mainnet from a laptop key or from chat instructions.
- Never put keypairs, seed phrases or RPC keys in the repository, in issues or in chat.
- Never turn on `LAUNCHPAD_MAINNET` before steps 1–4 have evidence.
- Never claim "mainnet-ready" for a feature without its signatures in `docs/EVIDENCE.md`.
