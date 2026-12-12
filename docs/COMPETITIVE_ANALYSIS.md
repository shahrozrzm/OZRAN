# Competitive analysis — Solana launchpads

**Caveat.** This is a general, qualitative comparison of the feature categories that Solana launchpads commonly offer. It comes from public knowledge of the market. **It was not re-verified against each competitor's current product during this work.** Competitors change fees, migration targets and features often. Check their live documentation before quoting any specific figure. No competitor fee, volume or user number is stated here on purpose.

## 1. Feature categories in the market

| Category | Common in the market | OZRAN today |
|---|---|---|
| Bonding-curve launch | yes: fixed-supply token sold on a virtual-reserve curve | yes (on chain, Devnet) |
| Automatic graduation to an AMM | yes: usually to a pool on a major DEX | yes, to Raydium CPMM, permissionless; verified on Devnet |
| LP handling at graduation | usually burned | burn **or** time lock, chosen at creation and readable on chain |
| Anti-sniper / launch protection | varies; often none or off-chain only | on-chain start time, caps, per-wallet budget, one buy per slot, no-sell window, plus labelled monitoring |
| Team / investor vesting | usually a separate third-party locker | built-in locker (linear or tranches), compared with the declared tokenomics |
| Project review | rare, and when present often looks like an endorsement | statuses with public history and reasons; always labelled "not an audit" |
| Risk scoring | usually third-party sites | built-in Trust Score with every factor explained, including OZRAN-specific factors |
| Creator history | rare | facts and gaps; no fabricated score |
| Discovery ranking | popularity, often mixed with paid boosts | published criteria; safety shown, never ranked; sponsored items labelled and separate |
| Pre-launch simulator | rare | curve simulator with three scenarios, using the program's own maths |

## 2. Where OZRAN differs

1. **Proof over promises.**
   - Lock and burn badges come from on-chain reads only.
   - Third-party lockers are shown as unverified.
   - Approval is never presented as safety.
2. **Protection enforced in the program.** The protection rules are program checks, not front-end filters. OZRAN still does not claim to stop all bots or MEV.
3. **Transparent ranking.** The criteria are published. Paid placement cannot change the order and is labelled.
4. **Non-custodial throughout.** OZRAN has no admin path to curve funds, LP or locks.

## 3. Gaps compared with mature launchpads

| Gap | Note |
|---|---|
| Not live on Mainnet | needs an independent audit and owner actions (`MAINNET_READINESS_REPORT.md`) |
| One migration target | Raydium CPMM only; Meteora not implemented |
| No liquidity or user base yet | discovery and analytics become useful only with activity |
| Social features (comments, live chat on curves) | not implemented |
| Real-time streaming (websockets) | data is polled and cached, to keep costs low |
| Third-party locker reading | not implemented (shown as unverified) |
| Sponsored placement sales | display only; selling is not implemented |
