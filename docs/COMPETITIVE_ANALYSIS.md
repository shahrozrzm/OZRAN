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

## 4. Competitor workflows checked on 2026-12-16

Sources are the competitors' own documentation where possible. Third-party articles disagree with official docs on several points, so figures below are **not** quoted as facts in the product. Re-check before using any number.

| Platform | Curve and graduation | Anti-sniper | Creator economics | LP after graduation |
|---|---|---|---|---|
| Pump.fun | Bonding curve; graduates to its own DEX, PumpSwap (since March 2025) | Not a documented creator setting | Creator share of trading fees; tiered by market cap (third-party reports, unverified) | Pool on PumpSwap |
| Raydium LaunchLab | Curve to a configured Raydium pool | Not a documented creator setting | Curve-phase creator fee claimed from a vault; post-migration LP-fee share via a "Fee Key" NFT plus a separate CPMM creator fee. Raydium's own pages disagree on where that rate lives. | Mostly burned, part locked (config-dependent) |
| Meteora DBC | Configurable curve; migrates to DAMM v2 (v1 deprecated for new pools) by a migration keeper | **Fee scheduler**: a high starting fee that decays over time | Partner/creator fees configured per pool; fixed protocol migration fee | DAMM v2 pool |
| Jupiter Studio | Built on Meteora DBC; graduates to a Meteora DAMM v2 pool | Optional in Custom mode: a very high early fee that decays (exact window differs between sources) | Trading fee split with the creator, before and after graduation; creator vesting starts at graduation, up to 80 % of supply | Locked (some older configs unlock 50 % after one year) |

Sources: [Raydium LaunchLab overview](https://docs.raydium.io/products/launchlab/overview) · [Raydium creator fees](https://docs.raydium.io/raydium/launchlab/for-creators/how-creator-fees-work) · [Raydium LaunchLab & CPMM fee reference](https://docs.raydium.io/raydium/build/tips-and-gotchas/launchlab-and-cpmm-fee-reference) · [Meteora DBC](https://docs.meteora.ag/overview/products/dbc/what-is-dbc.md) · [Meteora DBC migration](https://docs.meteora.ag/overview/products/dbc/migration.md) · [Meteora fee scheduler](https://docs.meteora.ag/meteoras-anti-sniper-suite-a.s.s./meteoras-anti-sniper-suite/fee-scheduler) · [Jupiter Studio: launching a token](https://docs.jup.ag/user-docs/launch/studio/launching-a-token) · [Jupiter Studio FAQ](https://docs.jup.ag/user-docs/launch/studio/faq) · [The Block on PumpSwap](https://www.theblock.co/post/347360/pump-fun-launches-dex-called-pumpswap-to-instantly-migrate-graduated-tokens)

## 5. What OZRAN takes from this (master mission)

| Idea seen in the market | OZRAN decision |
|---|---|
| Simple and advanced launch modes (Jupiter Studio "Meme" vs "Custom") | **Implemented in this mission:** wizard with Beginner / Advanced mode and templates. Templates only fill the form; every value stays visible and editable. |
| Decaying anti-sniper fee (Meteora, Jupiter) | **Not implemented.** OZRAN enforces hard caps (budget, max buy, one buy per slot) instead of taxing early buyers. A fee scheduler would be a program change needing review and an audit. Recorded as PLANNED. |
| Post-graduation creator fee share (Raydium, Jupiter) | **Not implemented.** OZRAN burns or time-locks LP. Recorded as PLANNED, needs owner policy. |
| Migration to Meteora DAMM v2 | **Not implemented.** Modular design in `LIQUIDITY_MIGRATION.md`; recorded as PLANNED. |
| Pre-launch risk view | **Implemented in this mission:** Launch Intelligence reviews the configuration before signing, rule by rule, with no score. |
