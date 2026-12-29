# $OZRN launch roadmap: liquidity, exchanges, Mainnet gates, legal issues, execution order

**Status: plan only.** Nothing in this document has been executed on Mainnet:

- no token has been minted;
- no pool has been created;
- no exchange has been contacted;
- no listing exists or is implied.

Every step marked ⚠ needs the owner's explicit approval at that moment, because it spends funds or cannot be undone.

The allocation percentages are still **not final**. See `docs/OZRN_TOKENOMICS_SCENARIOS.md` (scenarios S1–S3).

---

## 1. Liquidity and exchange roadmap (P6)

### 1.1 Venues and what each one actually means

| Venue | Type | What "being on it" means | What OZRAN code already supports |
|---|---|---|---|
| **Raydium** (CPMM) | AMM DEX | Anyone can create a pool by depositing both sides. Raydium charges a pool-creation fee, which changes, so read it in the Raydium UI before creating. | Devnet pool trades (`devnet-trade.tsx`); Trust Score reads CPMM pools and LP burn |
| **Jupiter** | Aggregator, not a venue | Routes through pools on integrated DEXs. A token becomes swappable through Jupiter once a liquid pool exists on one of them. Jupiter's token-list tags (for example "verified") follow Jupiter's own process and are not something we can grant ourselves. | Mainnet swaps, limit orders and DCA go through Jupiter |
| **Meteora** (DLMM / DAMM) | AMM DEX | Alternative or second pool. DLMM uses binned concentrated liquidity and needs active range management. | Routed through Jupiter; no direct integration |
| **Orca** (Whirlpools) | CLMM DEX | Concentrated liquidity. Better capital efficiency, but positions can go out of range. | Routed through Jupiter; no direct integration |
| **MEXC** | Centralized exchange | Listing is **the exchange's decision**. It involves an application, due diligence and commercial terms set by MEXC. | None. No contact has been made and **no listing exists** |
| **pump.fun** (scenario path A, on hold since 2026-12-27) | Bonding curve | The token is created on pump.fun. When the curve completes, liquidity migrates under pump.fun's rules. | `NEXT_PUBLIC_OZRN_MINT` is set after launch |

### 1.2 Recommended order (path B: self-minted)

1. **Single primary pool on Raydium CPMM** (SOL/OZRN).
   - Size it with the simulator (`/app/simulator`; tables in `OZRN_TOKENOMICS_SCENARIOS.md`).
   - ⚠ Create the pool.
   - ⚠ Burn or lock the LP tokens and publish the transaction signature.
   - Jupiter routing follows automatically once the pool is indexed. Check it with a small quote, not an announcement.
2. **Observe for at least one to two weeks:**
   - depth at ±2%;
   - holder concentration (Trust Score);
   - monitoring alerts (`docs/INCIDENT_RESPONSE.md`).
3. **Optional second venue** (Meteora DAMM or Orca), only if depth or price-impact data shows a need.
   - ⚠ A separate approval is needed for the extra liquidity.
4. **Centralized exchanges (MEXC or others)**, only after:
   - independent audits are published;
   - legal review is complete;
   - organic volume is shown on-chain.

   Prepare the documents the exchange asks for. Do **not** pay any "listing agent" or intermediary whose identity is
   not verified through the exchange's official channels.

### 1.3 Liquidity risks to manage

- **Concentration of LP.** Burn or lock it. An unlocked LP lets the holder pull liquidity.
- **Bootstrap price impact.**
  - A pool with 50 SOL moves several percent on a 1 SOL trade.
  - The scenario tables show the exact price impact for each pool size.
- **Sniping at pool creation.**
  - Use one transaction that creates the pool and adds liquidity.
  - Do not pre-announce the exact minute.
- **Market making.** Any market-maker agreement is a contract with legal and disclosure implications (§3). None exists.

---

## 2. Mainnet readiness gates (P14)

Detailed technical checklist: `docs/MAINNET_READINESS_REPORT.md` §3. Procedure: `docs/MAINNET_DEPLOYMENT.md`.

| # | Gate | Status | Evidence / owner |
|---|---|---|---|
| G1 | Programs pass all tests (unit, property, LiteSVM, CPMM) | DEVNET VERIFIED | CI program workflows; `docs/EVIDENCE.md` |
| G2 | Reproducible (verifiable) build hashes match Devnet | DEVNET VERIFIED | `docs/MAINNET_READINESS_REPORT.md` §1.5 |
| G3 | **Independent security audit** of `ozran-launchpad` and `ozran-trading-vault` | **BLOCKED**: owner must engage an auditor | `docs/AUDIT_PACKAGE.md` is ready to hand over |
| G4 | Rust dependency upgrade (RustSec items) and rebuild | NOT STARTED: deliberately waits for the audit's lockfile | `docs/SUPPLY_CHAIN.md` §3 |
| G5 | Upgrade authority moved to Squads 2-of-3 | DEVNET VERIFIED (rehearsal) | `docs/SQUADS_OWNER_REHEARSAL.md`; Mainnet needs ⚠ owner keys |
| G6 | Monitoring and alerts with real channels | PARTIALLY COMPLETE | Code live; owner sets `TELEGRAM_*` / `RESEND_*` secrets |
| G7 | Emergency switches tested | COMPLETE | `tests/e2e/ops.spec.ts`, `tests/integration/ops.db.test.ts` |
| G8 | Production database backups and restore drill | COMPLETE for the test phase: daily, encrypted, each one restored as a test | `docs/PRODUCTION_MONITORING_REPORT.md` (runs of 2026-12-24 and 12-25) |
| G9 | Legal review of Terms, Risk, Privacy, launchpad terms, fees | **BLOCKED**: owner's counsel | §3 below |
| G10 | Final token allocations approved | **BLOCKED**: owner decision | `docs/OZRN_TOKENOMICS_SCENARIOS.md` |
| G11 | Owner's explicit go-live approval | NOT GIVEN | — |

**The project is not production-ready for Mainnet programs or the $OZRN token** until G3, G9, G10 and G11 are
closed.

The web app's Mainnet features that do not use OZRAN programs are **built, but switched off**: Jupiter swaps, limit orders, recurring
buys and token creation. Mainnet as a whole is off, and each service has a switch of its own (`MAINNET_SERVICES` in
`docs/ENVIRONMENT.md`). None of them was ever used with real money. The Trust Score and market data only read Mainnet; they are live.

---

## 3. Legal issues to put to counsel (no conclusions drawn here)

These are **questions**, not answers. Nothing here is legal advice. The answers depend on the jurisdictions of the
operator and of the users.

1. **Token classification.** Could $OZRN, or tokens sold on the launchpad, be treated as securities or investment
   contracts in the relevant jurisdictions (for example the US, the EU under MiCA, the UK)? Does a team or treasury
   allocation change that?
2. **Launchpad.** Does running sales for third-party projects require a licence or registration? Who is responsible
   for disclosures: the project, OZRAN, or both?
3. **Fees.** Is a platform fee on swaps and token creation a regulated activity in the operator's jurisdiction? How
   should it be disclosed? (Today it is shown before signing and receipted.)
4. **Copy trading.** Could copy trading be treated as investment advice or portfolio management, even when
   non-custodial and executed from the user's own wallet or vault?
5. **Sanctions and geography.** Which jurisdictions must be blocked? What screening is expected of a non-custodial
   interface?
6. **AML / KYC.** Does any feature (launchpad, fees, treasury) bring the operator into scope for KYC or AML duties?
7. **Privacy.** Do GDPR and similar laws apply to wallet addresses, IP logs and support tickets? What retention
   periods are appropriate? (The audit log keeps hashes but allows clearing IP and actor fields.)
8. **Governance polls.** Can non-binding wallet polls be presented as "governance" without implying rights?
9. **Exchange and market-maker agreements.** What disclosure and conflict rules apply if any are signed?
10. **Tax.** How should treasury revenue in SOL be treated and reported?

---

## 4. Costs (P15)

Ongoing and one-off costs: `docs/COSTS.md`, updated with the items added in this round.

---

## 5. Execution order (P16)

Each ⚠ step waits for the owner. Steps without ⚠ are already done or are code work.

1. Web platform on Devnet, with every feature tested in CI: **done**.
2. Monitoring, emergency switches, audit chain, reconciliation, security scans: **done** (code).
3. Owner sets alert channels (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, Resend) as GitHub secrets: ⚠ owner.
4. Owner sets up production backups and runs one restore drill: ⚠ owner.
5. Engage independent auditors with `docs/AUDIT_PACKAGE.md`: ⚠ owner; may be a paid service.
6. Fix audit findings, upgrade the Rust dependencies, rebuild verifiably, re-run all tests on Devnet.
7. Legal review of the questions in §3, then update the public pages: ⚠ owner and counsel.
8. Decide final allocations: ⚠ owner.
9. Move the Mainnet upgrade authority to Squads 2-of-3: ⚠ owner keys.
10. Deploy the programs to Mainnet: ⚠ owner; spends SOL and is effectively irreversible.
11. Smoke test with small amounts (`MAINNET_DEPLOYMENT.md` §6): ⚠ owner.
12. Mint $OZRN and revoke authorities: ⚠ owner; irreversible.
13. Create the Raydium pool, then burn or lock the LP: ⚠ owner; spends SOL and is irreversible.
14. Observe, then decide on second venues or exchanges (§1.2): ⚠ owner.
