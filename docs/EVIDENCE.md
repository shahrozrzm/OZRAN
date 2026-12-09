# OZRAN — on-chain evidence

Only transactions that can be looked up on a public explorer go here. Simulations are listed separately and are
never counted as proof that a feature works with real funds. Read any entry with
`npx tsx scripts/inspect-tx.mts <signature> [mainnet|devnet]` (read-only).

## Simulations (no funds moved)

| Date | Cluster | What | Result |
|---|---|---|---|
| 2026-12-07 | devnet | Token creation, SPL + Token-2022, 6 cases incl. max-length and Unicode metadata, 0.05 SOL fee | all succeed; Token-2022 account size equals funded size; treasury +0.05 SOL |
| 2026-12-07 | mainnet | Client-side checks on real Jupiter swap / limit / DCA transactions, honest and tampered | honest pass, tampered rejected |
| 2026-12-05 | mainnet | Swap fee injection on real Jupiter buy and sell routes | `err=null` for both |

## Devnet transactions

| Date | What | Signature | Checked |
|---|---|---|---|
| 2026-12-04 | SPL + Metaplex token creation | `4fcA8kyjvuoHmipLXjvfvwjMVWPX3G9R2FSZnfGeBRBp8PbvkX4Rm21skyZp1zAdakyecPjrhqvc4BndVGwibuiB` | success, but **paid by the treasury wallet itself: no fee charged.** Proves creation, not fee collection |
| pending | `scripts/devnet-evidence.mts` run: SPL + Token-2022 create, mint more, make immutable, revoke, refused mint | — | waiting for devnet SOL in `H8aUvGYQRtWvJdUGE7RQ4PcHXRHmqq8SmkuNBX4qnqxj` |

## Mainnet transactions

None yet. The mainnet treasury had no transactions on 2026-12-07.

These are made by the owner with their own wallet and small amounts; OZRAN never signs. Each one is then checked with
`scripts/inspect-tx.mts` and against the fee ledger (Admin → Revenue).

| # | Test | Amount | Expected on-chain | Signature | Result |
|---|---|---|---|---|---|
| M1 | Swap SOL → USDC | ~0.05 SOL | success; programs Jupiter Swap + System; treasury receives 0.3 % of the SOL spent (if the treasury holds SOL) | — | — |
| M2 | Swap USDC → SOL | ~5 USDC | success; treasury receives 0.3 % of the SOL quoted | — | — |
| M3 | Limit order placed, then cancelled | ≥ Jupiter minimum | two successes; funds back after cancel; no OZRAN fee | — | — |
| M4 | DCA order placed (2 × 50 USDC minimum), then cancelled | 100 USDC | two successes; remaining funds back after cancel; no OZRAN fee | — | — |
| M5 | Token creation | 0.05 SOL fee + ~0.01 SOL rent | success; treasury receives exactly 0.05 SOL; FeeReceipt recorded | — | — |
| M6 | Mint additional supply on the M5 token | ~0.002 SOL fees | success; supply grows by exactly the amount; recorded as `token_mint` | — | — |

## Launchpad program upgrade (devnet, 2026-12-09)

- Workflow run https://github.com/shahrozrzm/OZRAN/actions/runs/48329089932: `cargo test` passed in CI, SBF build, deploy.
  Program `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3`, ProgramData `J1Q3VqbgwaU3XhdxS6bNZ5CUsQrnmk2ik7LJzixwxEK`,
  last deployed in slot 531220564, data length 406,728 bytes, upgrade authority `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK`
  (a single devnet key: issue L1 still open).
- Simulation against the live program: `set_paused` and `close_contribution` on a non-existent sale both log
  `Instruction: SetPaused` / `Instruction: CloseContribution` and fail with `AccountNotInitialized` (3012) on `sale`,
  i.e. the deployed program has the new instructions and refuses a fake sale. The previous version would fail with
  `InstructionFallbackNotFound`.
- **Not yet done:** a real end-to-end devnet sale (create → contribute → pause/resume → finalize → claim → sweep → close)
  with signatures. Needs a funded devnet wallet and a classic-SPL test token.
