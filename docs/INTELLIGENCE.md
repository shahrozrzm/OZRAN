# Intelligence features (P5)

The prompt asked for seven intelligence features and for no duplicates. This file maps each one to what exists, what
was added in this round, and its status. Statuses follow the P19 vocabulary.

| Feature | Where | Data source | Status |
|---|---|---|---|
| Wallet Intelligence | existing Wallet Scanner (`/app/scanner/wallet`) | Solana RPC (holdings, history) + Jupiter prices | COMPLETE (existing; not rebuilt) |
| Whale Alerts | existing Watched Wallets + activity notifications (`src/lib/alerts/wallets.ts`, cron every 5 min) | Solana RPC signatures | COMPLETE (existing; Mainnet). A value threshold ("only moves above X SOL") is **not built** |
| Launch Radar | existing Market → "New" and "Boosted" categories, plus Trust Score per token | DexScreener (new pairs and profiles) + Trust Score engine | COMPLETE (existing). A combined "new + risk class" list was not built, because it would run a full Trust Score (about 8 RPC calls) per listed token |
| Unlock Tracker | **new**: `/app/launchpad/unlocks`, `GET /api/launchpad/unlocks`, `src/lib/intel/unlocks.ts` | OZRAN launchpad sale accounts **on the chain** (tge_bps, cliff, vesting, totals) using the program's own `vested()` formula | COMPLETE in code with unit tests. No local sale exists, so it is **not yet verified against a live sale**. It is checked on Devnet after deploy (see EVIDENCE) |
| Verified Project | existing launchpad review (APPROVED status, admin-moderated) + Trust Score on the project's mint | admin review + chain | PARTIALLY COMPLETE: there is no separate "verified" badge with its own checklist. A badge would make a claim about a project, so it needs the owner's criteria first |
| Portfolio Risk | **new**: card on `/app/portfolio`, `POST /api/portfolio/risk`, `src/lib/intel/portfolio-risk.ts` | Trust Score of each token (shared 2-minute cache), weighted by the values from `/api/portfolio` | COMPLETE in code. Unit tests cover the maths. The live run depends on RPC and is **not covered by e2e** |
| Community Governance | **new**: `/app/governance`, `/api/governance*`, models `GovProposal`/`GovVote` | each vote is a wallet signature over a deterministic message, stored with the signature so anyone can re-verify | COMPLETE (DB integration test with real ed25519 signatures; e2e for the public page) |

## Governance rules (as required: wallet-based, no token governance)

- **Votes:** one vote per account **and** per wallet in each poll. The wallet must be linked to the account.
- **Signing:**
  - The vote is a signed message, not a transaction. No funds move.
  - The message names the poll, the choice and the wallet, so a signature cannot be replayed for another choice or poll.
- **Weighting and effect:** votes are not weighted by any token, and polls are **non-binding**. The UI says that several wallets can belong to one person.
- **Administration:**
  - Polls are created and closed by `admin.settings.manage`, and both actions are audit-logged.
  - Votes are never edited.
- **Token-weighted governance is not built.** It would need the owner's approval, and a decision on snapshot vs. on-chain voting.

## Not built, and why

- **Whale value thresholds:** this would need transaction parsing per signature, which costs more RPC calls. Planned as an option on watched wallets.
- **Verified badge criteria:** an owner decision, because the badge makes a public claim.
- **Launch Radar with live risk class:** this costs RPC calls per token. The Trust Score page and links cover it today.
