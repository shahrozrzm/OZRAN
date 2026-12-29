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
| 2026-12-09 | `scripts/devnet-evidence.mts` (run [48419444410](https://github.com/shahrozrzm/OZRAN/actions/runs/48419444410)), paid by the devnet deployer: 25 checks PASS | see below | every check read back from the chain |

Token run 2026-12-09 (wallet `ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK`; treasury `Er6D2qSJ…` received exactly 0.05 SOL in each creation transaction):

| Step | Signature |
|---|---|
| SPL create `3o1BqEmd…` (fee 0.05 SOL to the treasury) | `5TfMRbsZ6S4W7G6GgyNLksRRCH6k5me2uKTksdRkfnEKqsm1sdEJrmE2WjdwYDZvwQoMHfDpi8Np8htWmtM3B8Pd` |
| SPL mint more 500 (supply +500 exactly) | `477Xvo2sJDSZXcYdn9vR26GLa6fAfUgFwuZWRp7d9PSzpWAs7tLtdh5bZPP6S2RPdbYFTJBCPECanExwVuQjw2Bn` |
| SPL make metadata immutable | `3LnHZfvpGV6gPi7yyX6v7DkHEBLJmyYSSj4nhCns1qbEPeC2yAqzaaRJqdhZZPL3yhVQr2NPBA4363PrcWGKdBDF` |
| SPL revoke mint authority (a later mint is refused) | `41UEPvBJK34TNLTJb2n2FotVASW8em3qdh8FTTTRLEtXeWwtykh94i2Zf2kmX2qEgtNY2aegSZk2DKeubTNJDJEg` |
| Token-2022 create `9J6BkXuu…` (fee 0.05 SOL; size equals funded size; pointer to itself) | `3EXrtp7JPp42yxDfzaw2zXeGCo6yQ4PmEqRDeg24UVTc2AUNTuWFNB2vY1WBCPZxq141H4k7zLSXRs5tmH8ofRwu` |
| Token-2022 mint more 500 | `56ru2nb4bqLuANLfa3CpKL5UM97mNVfCZD9KcQgmNTBb3Uox3iwqcrzG5dSEn2x6XVBGGfg2kcdXkvJX35D6Q3iD` |
| Token-2022 make immutable (pointer authority removed) | `dQjccRt98fQF29zoaeti7zQA45SShj13988WFydqGfT56jxk3rC7UXkZy9fdtVg82vtk1yYCsYy9Q8xXDz7kzKu` |
| Token-2022 revoke mint authority (a later mint is refused) | `4SzcTdgPasruQ2UXZ3WRBS6sMF1qYpNFgmK2AbX99d4s6ZgSAVbVa5YdaZm2aahCfduV26GmqgeFQN3fxrdecnak` |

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
- **End-to-end devnet sale, 2026-12-09:** workflow `Devnet evidence` (mode=launchpad), run
  [48420568256](https://github.com/shahrozrzm/OZRAN/actions/runs/48420568256), script `scripts/launchpad-devnet-e2e.ts`.
  **18 checks PASS, "E2E OK".** Creator and guardian: the devnet deployer. Contributor and treasury: throwaway keys
  made in the run (their SOL was returned). Token `AS8fsnY2n2BUBASBKKKtqSGMD1a8vsjM8RGAsATyWMQi`.
  - Sale A `38Uw4vjS9M3pGEi85RJSWiMxEvyPLiQ6MmWQc9m5wnNL` (succeeds): 50,000 tokens deposited; 0.03 SOL raised.
    The program refused: a contribution while paused (`ContributionsPaused`), a pause by a stranger (`NotGuardian`), an
    early finalize (`StillRunning`), a second claim (`NothingToClaim`) and a sweep with nothing stray (`NothingToSweep`).
    Finalize sent exactly 0.03 SOL to the treasury and the 20,000 unsold tokens back to the creator. The contributor
    claimed 30,000 tokens. A stray 1,000 tokens sent into the vault were swept back exactly.
  - Sale B `3tbMW33pfy1umVKqgksAVhLgf8Y33kPaaQU8HsHhqnBN` (cancelled): a stranger could not cancel; the creator
    cancelled below the soft cap. The contributor was refunded 0.01 SOL and a second refund was refused
    (`AlreadyRefunded`). The creator reclaimed the 50,000 deposited tokens.

| Step | Transaction |
|---|---|
| token + fund contributor | [`3kMcHcBJ…`](https://explorer.solana.com/tx/3kMcHcBJ6Jzqb6A8dr32iitn5EWiD59qAL6aNdMDahvgUjuT6rvGGF4wiZVuHer9XrHcuFtDwqxsQsjnAuhGsYwh?cluster=devnet) |
| A create sale (deposits 50,000 tokens) | [`4yY2gmNs…`](https://explorer.solana.com/tx/4yY2gmNsuUw7JuLwx1DAXgiMoxThJ57cJ52rnjzaZdoYMRy7CSQZuDEh6EkXpCjaYvHN54fU8vRUDsice9EJR7Q?cluster=devnet) |
| A contribute 0.02 SOL | [`5u1rWwDx…`](https://explorer.solana.com/tx/5u1rWwDxg3z8nbZm8iFVF8phBkTKLVrLGq9tJ1KGr7dAcJf3fPWUbGZWjpH1h1SbB1RNoXnb2h8NYZBdXHBr7y9P?cluster=devnet) |
| A guardian pause | [`m9z1K3eJ…`](https://explorer.solana.com/tx/m9z1K3eJHdCo3g9gmUxNAZCC5r7mmMkjpHjKtdRks9Dq4R4jTnNzSzjs89krx9YmcPcCQVhDvmi4Q8jqZVMQXir?cluster=devnet) |
| A guardian resume | [`Jt6VPHpi…`](https://explorer.solana.com/tx/Jt6VPHpi9u1H2o7MFpidMBHA2DjErfePwvHi6eMGB5tRFJ934Vwzgawx2B3mWKLJFXW66iasEQmaj38k9cTPm2p?cluster=devnet) |
| A contribute 0.01 SOL | [`bbuJzVgM…`](https://explorer.solana.com/tx/bbuJzVgMFq8LaY358ajbvYqYtj6hwbigtEzQQ5Y1QG2V5o24iaCnDTBjhcdWdTeCH6HTspVjnNJvsopTc6yejzE?cluster=devnet) |
| A finalize | [`2R8N3s12…`](https://explorer.solana.com/tx/2R8N3s12y2YXtx1ZZdEcrycafhVmwEgVJWMVkzJevz4voTNz2NAUyqMTee6qSbrGnwUrkFNVGhkD5ct1mxy2xyff?cluster=devnet) |
| A claim | [`4J8c6bNC…`](https://explorer.solana.com/tx/4J8c6bNCH65oNdE6sHP3dbFFmRbQRZKGH3LtupFXcnNoxHwmqXrngwDzVxmkn5cxAAWq4QTARaS23RQmiVeFN2En?cluster=devnet) |
| A stray 1,000 tokens sent into the vault | [`4Qk2uaVH…`](https://explorer.solana.com/tx/4Qk2uaVHyB6dVMCqQMpv2X8pyzHTjhVfEL5UkVyYm7sAt8u1z8ALqQRHgzGvzUH27F7C7nSVmVc87cAxFvFwLC1Z?cluster=devnet) |
| A sweep stray tokens to the creator | [`MPexfK8o…`](https://explorer.solana.com/tx/MPexfK8ovZ9EqK4pk8Dy622o8rX3wdUEpnxTBG5b4CriQiWBLkyKq6DPQZmncoxaa4aiyoqefdzpJbeCfNweDK3?cluster=devnet) |
| A close contribution record | [`xiy6D9sC…`](https://explorer.solana.com/tx/xiy6D9sCK7NET4bjxMixRnMFL6ph4nuwDFoQQYX6NWt1wRAo5ePECBDw1A5srcHmRsNTxSo3vUc1uG1XDLEggHa?cluster=devnet) |
| B create sale | [`2ZPV3GFN…`](https://explorer.solana.com/tx/2ZPV3GFNC8Ps4SEm7V8VNCZbLNsRpWrdqz8LFXvtZ9T9HU3Zo862E4F1U1LoyBiRmxreSUV4YmHUm3TnfthMwsM9?cluster=devnet) |
| B contribute 0.01 SOL | [`3tAUhHxK…`](https://explorer.solana.com/tx/3tAUhHxKe5JysKN9vHWduSxSfvNMgVoVPmpNRSfByWrx4Lw5meWKu9JHQArx8xARxqyLi1vpG1JeHkGSyVC7regR?cluster=devnet) |
| B creator cancels (below soft cap) | [`Mtk4rZWB…`](https://explorer.solana.com/tx/Mtk4rZWBQsSRHZooSYSyjbnD9q4NGqEowapTF3aEJ65XLUZzUESJ1YVNucoVTiFzLam2g7v3yCtqyS9iufEt2pr?cluster=devnet) |
| B refund | [`122NfvJs…`](https://explorer.solana.com/tx/122NfvJsJKJdkZcGdFm61wZMTBct2L3E2Sc1TDAuWbTbMoVp4tvoifg7f7YjLHRvZvz4znfGnYtyWw52KoKU2DyB?cluster=devnet) |
| B creator reclaims the deposit | [`eMhejnps…`](https://explorer.solana.com/tx/eMhejnpsgDhki7dAWNhYCuggo1TNLuUu1MbAWPnp3xwzWSwwcQdp3kBjd7oNi2FUCgnJtBUSDFsRH9QBrWTuYaC?cluster=devnet) |
| B close contribution record | [`3fv4h9Qz…`](https://explorer.solana.com/tx/3fv4h9Qzn8FTTXGCSgcQFqVCaY7zQ68pxJefHok56XVhAFzHP3Ugh73skF5HXRiHiSc9D7N1ijx6TG1ZVax1rgKr?cluster=devnet) |
| return treasury wSOL | [`5Zb77Gvz…`](https://explorer.solana.com/tx/5Zb77GvzVP3u5bwwzXiHJRLwWLf48PCGP4bUnYgWQTX5tzMdVRfYc4faDUqJZyodfoWSRZcJGXZRhxA2GemSQxbu?cluster=devnet) |
| return contributor SOL | [`3V4FpEW7…`](https://explorer.solana.com/tx/3V4FpEW7rW9jN6yMoADYcZ4Fva1y6sjZYT4Qeae7hXqVtPxjVmBCKmeCC8iHZXta6H1M5U4fZZWgLQGbf3651vyB?cluster=devnet) |

## Verifiable redeploy (devnet, 2026-12-10)

Both programs were rebuilt with `solana-verify` (image `solanafoundation/solana-verifiable-build:4.4.2`, pinned in `Cargo.toml`) at commit `866feaa` and upgraded on Devnet.
The workflows fail unless the on-chain hash equals the build hash.

- **Launchpad** `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3`:
  - run 48495606450, slot 531468939;
  - signature `2AXRS5sSvyaqBP1E42KiiqKDqKsECkqzR7tZsJVVdmVEeNabsBQn5tN6YeZQCCDzx92GkK4ja6yGamKMA86JxQ8u`;
  - hash `24d540fd…a3f8`: MATCH.
- **Trading vault** `5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg`:
  - run 48495604638, slot 531469023;
  - signature `LC9rykgtMjedKtDjDn2KLgdUi1HCdC5TRo8KumC8r2Hbmm1c1vi2M4UhXgL5jVi8sCeNjH8QjN2b2sczFqTnjx7`;
  - hash `0551b1f5…2f48`: MATCH.
- **Independent check:** `verifiable-build.yml` run 48495608583 gives MATCH for both. Both signatures were checked with `getSignatureStatuses`: `finalized`, `err: null`.

Anyone can reproduce the result:

```bash
solana-verify build --library-name ozran_launchpad --base-image solanafoundation/solana-verifiable-build:4.4.2
solana-verify get-program-hash -u https://api.devnet.solana.com 9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3
```

## Launchpad attack checks (devnet, 2026-12-10)

Run [48502884950](https://github.com/shahrozrzm/OZRAN/actions/runs/48502884950): `scripts/launchpad-devnet-e2e.ts`, 25 PASS, 0 FAIL.

- Sales:
  - Sale A `7Lyjya559nVpumsxkJkTsCnW6a6Mi58T9SzwphGHfMuF`
  - Sale B `8tfB15HFX7LBqDjr6jA2Nbubm1t3kXMD45aVvkitxjHU`
- Throwaway attacker `7avxiueQcK8AMo9ddkQkx9YsU1YYVAF4E8aM8XziPmuq`. Each attack was refused by the program in simulation, and the attacker's balance did not change:
  - contribute through the victim's record: `ConstraintSeeds`;
  - finalize to the attacker as treasury: `ConstraintHasOne`;
  - claim through the victim's record: `ConstraintSeeds`;
  - sweep to the attacker as creator: `ConstraintAddress`;
  - refund through the victim's record: `ConstraintSeeds`;
  - cancel or reclaim by a stranger: `Unauthorized`.
- Full log: `qa-audit/2026-12-10/round3/launchpad-devnet-e2e.txt`.

## Token creation through the server verifiers (devnet, 2026-12-10)

Run [48503564539](https://github.com/shahrozrzm/OZRAN/actions/runs/48503564539): 51 PASS, 0 FAIL. Log: `qa-audit/2026-12-10/round3/token-devnet-evidence.txt`.

| Step | Signature |
|---|---|
| SPL create `BTd5uvEe…` (fee 0.05 SOL) | `A9hqzj1prwuNxUuZTstRUXw5EjdZYft2Na2dZssnFefuHyyyqcgteW5UYCTec31yfAYFA6kqLG78hTAeQDVJZwZ` |
| SPL mint more 500 | `3cDvLjLKEse7v6GdzNdhnppVUXuJYKwHsVMDq3NmcDZU8zbswP9vv28KiHRW5FTLMWbZC6yLyf6D44Z8QyYKf2TP` |
| SPL make immutable | `2VuefzA1WTLdkMrFvEERacyGh6JrTLAZb3uVTsatemZ5MTZcc8ksQxmfDcz6wsLsrdKtrrKPxBfQXdFzjJEpwV6q` |
| SPL revoke mint authority | `3TGXdrrtQbjpSpzynXe6i9EyfsLNqrBZRNWeTQxvHd4wN6qpT6e4uWAdNLUU1AHAzZST4qTkuxkpv8sGC3GRU5s7` |
| Token-2022 create `6kDv5idH…` (fee 0.05 SOL) | `2B1kbZH46Fd1KoreMqqFhbegX5UvCAZukanDaSPWJtS89bQDt76wFajrFXbeh1d6dvbUajk7KFreZqb8LBUHgvjH` |
| Token-2022 mint more 500 | `oPcxsgcgMmxtYAtYkgAqCWorz9F9KhCJk51BcY19KUMLAhCfxfugm8sUj7qf41Hnxfb2k11H67R3p9T4uXnvMq7` |
| Token-2022 make immutable | `54MYan83UxZqEn6FzXeqd2iFyjqzDDA38hZzVUVd2kxQeZz1mCTzs9gRmJnk9KvjNNNStxZ1bCPRP7aygEDFWqag` |
| Token-2022 revoke mint authority | `3Gw3cReCSEacpKpChnU44SPwgSxTkoLrYuqMqB83Zp21F2Us9QHHfGcdT4f37J5Dxaatn4QDYq8hmrxUdNJHwVbQ` |

On these transactions, the server's verifiers accepted the real ones and rejected 6 false creation claims and 3 false mint-more claims for each token program.

## Server copy-trading executor, live (devnet, 2026-12-10)

Run [48505952288](https://github.com/shahrozrzm/OZRAN/actions/runs/48505952288): `scripts/vault-executor-devnet-live.ts`, 15 PASS, 0 FAIL. Log: `qa-audit/2026-12-10/round3/executor-devnet-live.txt`.

| Step | Signature |
|---|---|
| Leader buys 0.01 SOL | `52s7FZp2UpWmhA1exJsRiZRtknMtuE1etfJifcsDj6ZqyH92FJhKQXp5KARhMat9bjmW8FsJcj5AnJR4EpqbDgUf` |
| **Server executor copies the buy** (0.005 SOL into the vault) | `3UuVc2WgsNwb8uhB5sJw82ASSMkuP4WQ3Yp7pye2B8sd8XeZC8RE22XAqNDVhR3KtfY7nkQ6zp3hGGC7ZxL7ifKz` |
| Leader sells 100% | `3kXAHR9UZh1pZ1wtu6787Vud1n1eKkBfjnkWzWAasncHDhQ1eqiLzdBfDC3bQpNYvvPANzr7nBm7h2xLFW8GoXEV` |
| **Server executor copies the sell** (position closed) | `PYpuRvt9VrqQZxRzW3zKY2YVimefGsVBRpT277i7WjxcAyKSPjmEb1BbKqppvbyLi9tMsNJNcLMLsixbHJYvh7s` |
| Owner pauses the vault: the job stops, the program refuses (`ExecutionPaused`) | `4vqsH48iaWJqWDG4ahmULDteNeQ4ukMNeKFQzTzJX9X264BtptBTTcJDGyV9EdrWWbsE2GzDpEhb6AgBAVvaJkjg` |
| Owner resumes and revokes the executor: the program refuses it (`NotExecutor`) | `2UPz1S4j8pgCnmzhY6rvm5xaXGDJ5WBMJxw7NMfcxiuvTM8uJTvHpv3SsXdNfccgaBYMuCpMZ1pwgg11C6ZjZyWv` |
| Owner withdraws all vault SOL | `4mBcJxWtv86Z5BsCzmvfdj1wSXUoicGhsYMpqJGf5FUQeL7uwcTVwbpkzpUHhXM2JZN6NYBuqqMvRv7MzMYt7T6x` |

Replay of the copied buy's signal: refused in simulation, because the receipt account already exists.
The executor and leader keys were made in the run and discarded; the database was a throwaway CI service.


## 2026-12-10 — Mainnet readiness phase (code commit `da0e780`)

- **Owner Devnet tests with Phantom.** All verified on chain by reading the transactions:
  - token creation `4oyuEAh4…`: mint `2LFWmg8TZAhLG7SFWTcZjL77CnHaZTLTHRJv74w82Yzp`, exactly 0.05 SOL to `DrQADo…`, receipt OZR-000001;
  - CPMM pool creation `3vHv8M5H…`: 1 SOL + 10M tokens;
  - pool sell `2bmGHAKW…`: 900,000 tokens for about 0.0988 SOL, made before the pool fee existed.
- **Production diagnostics (read-only)**, run [48525218043](https://github.com/shahrozrzm/OZRAN/actions/runs/48525218043):
  - migrations applied;
  - 16 rate-limit buckets, so the shared limiter is live;
  - fee rows read;
  - `trading_bps:mainnet` still points at `Er6D…` (H-1);
  - Hyperdrive caching is on (M-1).
- **Programs:** on-chain hashes equal the verified build (§1.5 of `docs/MAINNET_READINESS_REPORT.md`). Neither program is on Mainnet.
- **Suites:**
  - Vitest 221 passed, 1 skipped (live S3);
  - cargo: launchpad 29, vault 21;
  - API probe 149 PASS / 4 INFO / 1 wrong expectation;
  - admin matrix 48/48.
  - Outputs: `qa-audit/2026-12-10/round4/`.
- **Not done (owner):** V1, V3–V6 and V10–V13 in `docs/MANUAL_VERIFICATION.md`; Mainnet M1–M7.

### 2026-12-10 — treasury lock and Hyperdrive caching (commit `a536538`, owner-approved)

- **Deploy run** [48546896869](https://github.com/shahrozrzm/OZRAN/actions/runs/48546896869) succeeded.
  - The new step "Keep Hyperdrive query caching off" printed `caching: {"disabled":true}`.
- **Live `/api/trade/fee`** after the deploy:
  - `?network=mainnet` returns `treasury: DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5` (row `trading_bps:mainnet`). Before the lock it returned `Er6D…`.
  - `?network=devnet` returns the same treasury.
- **Tests:** `tests/integration/fee-treasury-lock.db.test.ts`, 6 tests; 2 fail when the lock is removed (mutation check).
  - Full suite: 40 files, 227 passed, 1 skipped (live S3).

### 2026-12-10 — uptime monitor (commit `03f13c3`)

- **First run** [48549103947](https://github.com/shahrozrzm/OZRAN/actions/runs/48549103947) succeeded:
  - pages return 200;
  - database, storage and both RPCs are operational;
  - Mainnet and Devnet swap fees are 30 bps to `DrQADo…`;
  - one warning: the Mainnet treasury holds 0 SOL.
- **Unit tests:** `tests/unit/uptime-check.test.ts` (3 tests).

### 2026-12-10 — launchpad `renounce_guardian` (commits `544ab77` and CI fix `5ffbc96`), owner-approved

- **Program tests:** 21/21 pass, including the new renounce test and renounce in the account-substitution matrix.
  - Mutation check: removing the "not while paused" guard fails the new test.
- **Devnet deploy** [48553006110](https://github.com/shahrozrzm/OZRAN/actions/runs/48553006110):
  - upgrade signature `43UyzanxPyoZtDVVi1uEfXrcEHmtZ6DmmKikAZRf1kJcGKDHyWvQaVj6J7amxhepwqJgok1V6Cfd8PquRD2Rx8L6`, slot 531555114;
  - on-chain hash equals the verifiable build: `d058769023eda8a10c0e824039b58d8c34e3d80017b060ecbd861787162e4982`.
  - The first attempt (48551281800) failed because Devnet now requires program extensions of at least 10,240 bytes. The workflows were fixed.
- **Devnet e2e** [48555499548](https://github.com/shahrozrzm/OZRAN/actions/runs/48555499548): **29 PASS / 0 FAIL**.
  - New checks:
    - renounce refused while paused (`RenounceWhilePaused`);
    - renounce by a stranger refused (`NotGuardian`);
    - guardian renounces: tx `3CYiSoi5tNCb9eUqLxoKRiah8zjyHUieVfqstyLBggLR4QuqkCsWW8vV8P5yXHPBm239iC1n6YjD7QtzsEVpoPEQ`;
    - guardian removed;
    - former guardian cannot pause.

### 2026-12-10 — CSP option A: Trusted Types report-only (commits `72d54ea`, `7f499d2`)

- **Live headers** after deploy:
  - `content-security-policy-report-only: require-trusted-types-for 'script'; report-uri /api/csp-report; report-to csp`;
  - `reporting-endpoints: csp="/api/csp-report"`.
- **Live endpoint:** `POST /api/csp-report` returns 204 for an empty report list and 400 for non-JSON.
- **Chromium on 12 main pages, before the default policy:**
  - every page reported `TrustedScriptURL` (Next.js chunk loading);
  - `/fa/app/launchpad` also reported `TrustedScript` (Zod `Function("")` probe).
  - These live test runs sent real reports. Expect a few "Security (CSP)" entries in Admin → Errors from 2026-12-10; they can be marked resolved.
- **After `7f499d2`:**
  - local production build: 0 violations on all 12 pages;
  - live: 11/12 clean on the first run after deploy (one root re-render on `/fa`, consistent with a page cached from the previous deploy); 0 on two further runs.
- **Tests:** `tests/unit/csp-report.test.ts` (6) and `tests/unit/trusted-types-boot.test.ts` (3).
  - Full suite: 43 files, 239 passed, 1 skipped (live S3).

## 2026-12-10 — Copy bot, production executor on Devnet (owner test)

The production executor was switched on for Devnet only (`COPY_AUTOMATION_NETWORKS=devnet`, `SWIG_EXECUTOR_KEY` set by
the owner; executor `A8tL3QVTBT8cBivcWDRFf8gt3sRo4cZACBPT4R9AYdVj`). `/api/status` reported it operational with 10 SOL.
All read back on chain:

- Token `2LFWmg8TZAhLG7SFWTcZjL77CnHaZTLTHRJv74w82Yzp`: the owner revoked mint and freeze authority (both null).
- Owner vault `Bp3z79XvzRUuHTjLDr4kfRPsM6KhVDnrHhcthTCgsaK5` (owner `Er6D…`): executor `A8tL…`, per-trade 0.01 SOL,
  daily cap 0.1 SOL, 0.1 wSOL deposited.
- First leader buy (`qqJRthsW…`, 0.01 SOL, leader `EFr2wFV8…`): skipped by the bot with "price impact above your
  limit". The per-trade size was then 0.1 SOL into a pool of about 1 SOL (impact about 9 %, limit 3 %). The screen
  worked as designed.
- Second leader buy (`3PMx3Ky2…`), copied by the server executor within about a minute:
  `58ikVSccBX92wwaMauCDjtrhBkYuCstmADxnG8RZWTjtfe1vjSAuCf2zixur7gWomhh3tTKosE96nngqNE3uKN9s`
  (vault program `ExecuteBuy` → CPMM `SwapBaseInput`): vault wSOL 0.1 → 0.09, vault received 80,130.969975 tokens.

Found during the test: pressing "turn on" while Phantom was on another account set up a vault for that account and
pointed the user's single vault automation at it. Nothing unsafe (the program checks the vault owner), but confusing.
- Leader sells half of its holding (`vbQ7cDur…`: 987,015.89 → 493,508.89 tokens). The server executor copied the
  sell 10 s later: `4v5aeTVV9cYBehT2CM9jfRxPTmM9YKwMtJ65wubz8zD8USQ3jAYCumMHNm1pfHDfWvfZxJzvss6eNABjJQdisBRK`
  (`ExecuteSell` → `SwapBaseInput`). The vault sold the same share of its position (80,130.97 → 40,073.50 tokens,
  rounded down) and received 0.004488289 SOL into the vault (0.09 → 0.094488289). Nothing left the vault.

## 2026-12-11 — Copy bot stage C: trading-vault upgrade on Devnet (commit `6d124fc`)

Workflow run [48810465167](https://github.com/shahrozrzm/OZRAN/actions/runs/48810465167) ("Trading vault program (Devnet)", mode `upgrade`), all steps green.

| Item | Value |
|---|---|
| Program | [`5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg`](https://explorer.solana.com/address/5PTATNYp898XddBJ8n3J5grWobp2vHcjpU7vNSLD2kAg?cluster=devnet), 449,952 bytes, slot 531945388 |
| Upgrade transaction | [56oZxTq7…](https://explorer.solana.com/tx/56oZxTq7sHVHt1hUxeLSsXfoPUBtWJdJwV4UQT953Zw8HsWPWkCSQ79mCPsodV5EkwteaLS1noMEFxFw21fJR9fx?cluster=devnet) |
| Verifiable build hash = on-chain hash | `56bdf9fec3991e6f4f0c1dba0c132a293843c04e93bddc4fb7679c25ea0f74a4` (step printed `MATCH`) |
| `set_fee` (30 bps, treasury `DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5`) | [4rEpyTip…](https://explorer.solana.com/tx/4rEpyTipfqXD9Tcvuikw55BBC8iGxSdCampECn3x2Wd5WU9NfnsczC3WJ3BqFZcdxHgGbuB5RhA1MS4nc4hCcBYj?cluster=devnet), fee config `26Lds4QKos6dnTLf4MR6LhJWpkHRqa5scw5UR9sZEass` |

Upgrade authority is still the Devnet deployer `ddH2v1x2…`. Existing vaults must turn automation on again (one `set_terms`
signature accepting the fee) before the executor trades for them; until then the executor stops with a clear reason.

### Live smoke after the stage C upgrade (Devnet, 2026-12-11)

Workflow run [48812169487](https://github.com/shahrozrzm/OZRAN/actions/runs/48812169487) (mode `smoke`, throwaway token, pool and executor key; Devnet SOL only). Printed `SMOKE OK`.

| Step | Transaction | Checked |
|---|---|---|
| Vault setup by the owner (includes `set_terms`) | [KCZsMeJS…](https://explorer.solana.com/tx/KCZsMeJSaPBJgTs5s5orEtio4CUDjzh5GojSR4FcnxEmKkH9WifehE18Xi1FnShFnwpxumegihwoBaV5wcPCSXy?cluster=devnet) | fee read on chain: 30 bps to `DrQADo…` |
| Executor buy 0.02 SOL (swap + fee) | [242nmvEm…](https://explorer.solana.com/tx/242nmvEm2SmYdaQ9W23dV8tgu6wHhn24kpmiav7SnBmovM38W5qF5ETx6rajgNjjiYryJfy1WxJeqf6ZAxDxSRxV?cluster=devnet) | 31,089,292,577 token units received (min 30,778,399,651); vault WSOL 50,000,000 → 30,000,001 |
| Executor sell 100% | [X2jUeyBU…](https://explorer.solana.com/tx/X2jUeyBUYdRpJSBeRwKsTYw7K3ZG9aNmn8ZA5PjWzTM7rSFVnATZyjPAGDn2vcTD2nUCs5cr29AMpYcAEPU4Yux?cluster=devnet) | vault +19,786,746 lamports (min 19,648,311); treasury WSOL 0 → 119,358 (buy + sell fees); position closed |
| Owner revoke + withdraw all | [3P9fidW3…](https://explorer.solana.com/tx/3P9fidW3JaPTBBYp58RQAT5rRcJVzDhhEUV5XBvhc5m2xuLxqqagpNFoznDtyQTV64EnAqUBD8tZpgtEBnNatagg?cluster=devnet) | |
| Executor returns leftover SOL | [5Jvjku7c…](https://explorer.solana.com/tx/5Jvjku7c7QGet1E6PUqVSEUZktuUHYk7AY9EGmz6aqjyLmArEYiZdCChv6Z8oncjuL9KmQCkbB63MWhorQXFKss2?cluster=devnet) | |

The automatic exit (`execute_exit`) is shown live in the next section.

### Live take-profit self-exit (Devnet, 2026-12-11)

Workflow run [48879789751](https://github.com/shahrozrzm/OZRAN/actions/runs/48879789751) (mode `smoke`), printed `SMOKE OK`.
The run before it, [48879463467](https://github.com/shahrozrzm/OZRAN/actions/runs/48879463467), **failed** at its second
buy (`OverLimit`: the vault's daily buy cap of 0.05 SOL already held an earlier run's buy) but showed green because the
step piped through `tee` without `pipefail`. Both were fixed in commit "Vault Devnet workflow: pipefail…"; the vault
WSOL that run left behind was withdrawn by this run.

| Step | Transaction | Checked |
|---|---|---|
| Executor buys 0.02 SOL again | [5SU7fhk1…](https://explorer.solana.com/tx/5SU7fhk1Xs5qB16NAmDT4isZWoThov1UFma8tPe9FngP3ALGt5BNT38mmKvWctVjgG1FaeSFAWqVMHhLRQgCKayT?cluster=devnet) | position cost 19,940,179 lamports |
| Owner signs take-profit +10 % (Terms exit floor 11,000 bps) | [2dmKPkEG…](https://explorer.solana.com/tx/2dmKPkEGGUc9wK3wQTzH4L3FHFHh38KSX6F6Q8jeyYqAfWpPiqG3m2EhzrbYFpbEY4wmuRRtfkyGMqUrTF4fVBx8?cluster=devnet) | floor 21,934,196 lamports |
| Exit before the price moved (min_out 1) | simulated against Devnet | refused with `FloorNotMet` (would have returned ~19,787,238) |
| Outside buyer (not the vault) buys 0.15 SOL in the pool | [2j6SUeuG…](https://explorer.solana.com/tx/2j6SUeuGSkQTJYLPztofz9JZt2VXj1DRj4tmMoKs1qBYEJSmNBpJ8zg3BEvTUEPYZLaoKG3yrpyaJH9ozsc7Fpm9?cluster=devnet) | price up |
| Executor `execute_exit`, 100 % | [4nnkbTg2…](https://explorer.solana.com/tx/4nnkbTg2bjcecrebyVPCvzNCf7agdPrdzYJsPzVdFkFyHn8N9RcyZoxY9w3Rg5WX7w4LNX7EzEwJbYt3ft4BtjT5?cluster=devnet) | vault +41,441,812 lamports net of the fee (≥ floor); position closed |
| Owner turns self-exits off again | [2B3SJuRC…](https://explorer.solana.com/tx/2B3SJuRCtrgmECLcYUK4GnVRHgE4LjYviLYUWiGKN2XJLr4NDSp1ttdkjXZpcuG683aNA4iPaRoN3cpz412AtNww?cluster=devnet) | |
| Owner revoke + withdraw all | [5xt5a4PE…](https://explorer.solana.com/tx/5xt5a4PENK95MFeeYKpgtYej4Qzv6aG7jYJXVQfVGeNERWWLobkMLZBHM3cJ6PhpafsRnnusonbz6ctzMW5YWnLv?cluster=devnet) | vault WSOL 0 |

A stop-loss exit uses the same instruction with a floor below 100 %; it is covered by the program and executor tests,
not by a live transaction. The server's own exit trigger (`checkExits` → `autoExit`) is covered by
`tests/integration/vault-exits.db.test.ts`; this smoke sends the exit from the script.

## 2026-12-11 — R-5: Squads v4 multisig rehearsal (Devnet, throwaway program)

Workflow run [48816641246](https://github.com/shahrozrzm/OZRAN/actions/runs/48816641246) (`squads-devnet-rehearsal.yml`, script `scripts/squads-devnet-rehearsal.ts`). Printed `REHEARSAL OK`.
OZRAN's own programs were **not** touched: the program here is `scripts/rehearsal-program` (it only logs its version),
deployed under a new throwaway ID and closed at the end. The three members were throwaway keys that existed only inside
the job; on Mainnet the members are the owner's hardware wallets (`docs/MAINNET_DEPLOYMENT.md` §3a).
Cost: 0.0064 Devnet SOL (3.851911 → 3.845506).

| Step | Transaction / result |
|---|---|
| Throwaway program (v1) | [`GxbW4S1W…`](https://explorer.solana.com/address/GxbW4S1WehDzKH3xcSyVXEWcBadZDDN3UvS2WJeb9LeV?cluster=devnet); call logs `rehearsal v1`: [9pWrNxEa…](https://explorer.solana.com/tx/9pWrNxEao4X4d1JXvJuWttw7KV5pnhLbSth7jKC6LfSo2yUcrM4L8zstskCPXrRhPsgnoFFWoLWdZYLjNBeeQhY?cluster=devnet) |
| Multisig 2-of-3, time lock 20 s, no config authority | [2RS6ZFdD…](https://explorer.solana.com/tx/2RS6ZFdDQcM6R7PdE3ybdULYs3EUP2NRogGBASfkAC8EsdCHcTvbLJ2YJP7Y1p2kVdMwWv1t1iWMeX83iy4SAMuW?cluster=devnet); multisig [`DYuBqZNp…`](https://explorer.solana.com/address/DYuBqZNpQ7AjGFm4G99YDobcGCErwGvkXXKLLRiSDvAj?cluster=devnet), vault [`5mgKv43v…`](https://explorer.solana.com/address/5mgKv43vzjzcQKTypzgjSde3HUTrapWT3tsDdQx8c39x?cluster=devnet) |
| Upgrade authority → vault | PASS (read back from the program data account) |
| Proposal #1: upgrade to v2 | [551D5A6f…](https://explorer.solana.com/tx/551D5A6facXbhRPpfxFzsac2JodhTURxyGie1ZKMGLMiTxpd9Q8ucnz19desYo6Zmo37hihnVA8iTZuLZJqdsgn9?cluster=devnet) |
| Approval 1 | [5yBPcnRT…](https://explorer.solana.com/tx/5yBPcnRTKz45fQpdXMvkmqMmnFgfmSaKwZGykXvEJLSS4XTZBjkt4jRcotPNQh6xkqnmC6af4NqpDvEqmUu4Bh7L?cluster=devnet) → execute refused with `InvalidProposalStatus` (PASS) |
| Approval 2 | [M8xRxeEh…](https://explorer.solana.com/tx/M8xRxeEhCnYNWb5ANbqBfe1ZC12pFucwtYRbWYf3RSbBufiM3iD7Y8MCzBUGgzrKhKYwZ1ZWbLCM7mq29H81VKL?cluster=devnet) → execute before the time lock refused with `TimeLockNotReleased` (PASS) |
| Upgrade executed after the time lock | [2XU1HKVX…](https://explorer.solana.com/tx/2XU1HKVXWqec52T9QJcUo9tcPjgygwUuuDy3KnRSApV5Rrwj1SotpSFSGBBpaXFmSD5MhGqwLFiL9rJUQW7iaDhL?cluster=devnet) |
| After the upgrade | program data equals v2 byte for byte; authority still the vault; call logs `rehearsal v2`: [67LpuLmg…](https://explorer.solana.com/tx/67LpuLmgDkQwYDq9jsNGcipKZHqfR9MkhLZYEDvYoeHbshoRz4WDBE3nCsqVJGgsTsEkJwNsS3564x79eD3SsfRS?cluster=devnet) (all PASS) |
| Proposal #2: close the program, 2 approvals, executed | [51YWcSNz…](https://explorer.solana.com/tx/51YWcSNzvh7XEULa748Yos8VbgrXViEgDp3xnM5z93Nahh9yyrLpYHrh9LXEvNL4cbaSKmy6RjQj71U2H5qgxrqx?cluster=devnet), [5HaiJbsh…](https://explorer.solana.com/tx/5HaiJbsheMpVXfDhLQNym2ssKFFTvsVENHtf6qomGGjad8umjM3WkQyu2Le2knBxj9iW9NcskgamAjFNHaDB1BKp?cluster=devnet), [2WmavYCX…](https://explorer.solana.com/tx/2WmavYCX8tDmjYmRj94AJQgSERULuVTcjUBBiLtkwJoRnb53BrNms27pExhJE7shzRazX9awkgutp1j55PwXUo7?cluster=devnet), [NHBVt9A8…](https://explorer.solana.com/tx/NHBVt9A8L7dd7g1DVnT7EVjhrYzZgBcwgWePbtLDuuTHfFpFPMMaydZkuaPcVz7CRsufjKtrCfRwoDvFxJAqam1?cluster=devnet); program data account closed (PASS) |

Earlier attempts (runs 48812173368, 48813907615, 48814492276, 48815206628) failed before any upgrade: a legacy SPL Memo
binary and an SBPF v0 build were refused by Devnet's loader, and the throwaway members had no SOL for the proposal rent.
Each was fixed in the script (commits on 2026-12-11); the full flow also passed on a local test validator with the
Squads program cloned from Devnet before run 48816641246.

What this does **not** cover (owner tasks): the same steps with the owner's three hardware wallets in the Squads app,
the 24 h time lock, and moving the authority of OZRAN's real programs (`docs/MAINNET_DEPLOYMENT.md` §3a, steps 1–5).

## 2026-12-12 — Database restore rehearsal (M-7, owner in the Neon console)

Done by the owner, guided step by step; no change to production.

| Step | Result |
|---|---|
| Project / plan | `my-first-project`, branch `production` (default), **Free plan**, Postgres 18, AWS US East 1 |
| Restore window | **History retention: 6 hours** |
| Restore | "Create child branch" from `production` with "Branch data and schema from a past point in time" (about 1 hour earlier) → branch `test-restore`, auto-delete after 1 day (expires 2026-12-14) |
| Check | `test-restore` holds the full table list (Launch … VaultTransaction) and the `User` table with 4 rows, matching the production user base at that time. No personal data is recorded here |
| Production | Untouched (no restore or reset on `production`) |

Conclusion: point-in-time restore works, but only within 6 hours on this plan. See `OPERATIONS.md` §3 and `REMAINING_ISSUES.md` M-7 for the longer-term copy.

## 2026-12-16 — Launch wizard: plan, Launch Intelligence and cost estimate on Devnet (part `wizard`)

Workflow run [49842272865](https://github.com/shahrozrzm/OZRAN/actions/runs/49842272865) (commit `bdd9300`), `devnet-evidence.yml` with `mode=curve parts=wizard`. Result: **PASS**.

| Step | Result |
|---|---|
| Token "W" (create, mint 1B, revoke mint authority) | [`3YnwDTiY…c5VFfu`](https://explorer.solana.com/tx/3YnwDTiYz1qe5hkftJ5NULrbYVB1iczKQ8h7ViPLPdqGFU6NKkBKyP6XdJFgpNAgSWQv54qyhP1hhQSEv6c5VFfu?cluster=devnet) |
| Beginner template plan (`planLaunch`) | Passes the program's own validation |
| Launch Intelligence (`analyzeLaunch`) | Burned LP reported as good; no mint-authority risk. Largest holders: **not checked** (public RPC rate limit on `getTokenLargestAccounts`, shown as "not checked", never as a pass) |
| Pre-signing estimate (`estimateCost`) | fee 5,000 + rent 2,618,775 = **2,623,775 lamports** (31,066 CU) |
| Curve create from the wizard plan | [`2y82ATr9…VgTfjt`](https://explorer.solana.com/tx/2y82ATr9LLztPmXt9BcqQNFvx9V7di6JMgKoyXYdT3cweFXfqdAKJahsjgTHNySjbXCTKVBtSsnN2VAWewVgTfjt?cluster=devnet) |
| SOL actually spent by the creator | **2,623,775 lamports**: equal to the estimate |

The earlier run 49839554430 failed before the estimate step on an RPC 429 at `getTokenLargestAccounts`; the script now retries and then records "not checked".
