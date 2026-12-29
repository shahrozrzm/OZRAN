# $OZRN: Token Creator review, tokenomics scenarios and mint checklist

> **Decided by the owner on 2026-12-27: the planned supply and allocation.** 1,000,000,000 OZRN: community and liquidity
> 70 %, treasury 10 % (locked, released in equal monthly parts over 24 months), team 20 % (**not locked**, includes
> marketing). First decided as S1 (team 10 % locked, marketing 10 %), changed by the owner the same day. The scenarios below
> all lock the team share, so none of them describes this plan: 200M unlocked tokens sold into a pool holding 200M would
> take out half of its SOL. It is a plan, shown as such on `/ozran` (`TOKENOMICS` in `src/lib/ozrn.ts`), and can change until the token
> exists. **Not decided:** the launch path, place and date, the pool size, how the 70 % splits between liquidity and
> community, a cliff, the lock tool, burning or locking the LP. No token has been minted, no pool or
> lock exists, and nothing here authorizes a mint.
>
> **The rest of this document: SCENARIOS ONLY.** Every number is model output from the Launch Simulator engine under the
> stated assumptions. None of it is a forecast or a promise of price, return or liquidity.

## 1. Two launch paths (the owner picks one)

| | A. Fair launch on pump.fun (on hold since 2026-12-27) | B. Self-minted with allocations + own pool |
|---|---|---|
| How | Token created on pump.fun; `NEXT_PUBLIC_OZRN_MINT` is set after launch (`src/lib/ozrn.ts`) | Minted with the OZRAN Token Creator (or CLI), allocations sent to vesting/lock contracts, pool on Raydium CPMM |
| Supply | fixed 1,000,000,000 by pump.fun | 1,000,000,000, chosen by us |
| Team/treasury allocation | none by design; the team can only **buy** on the curve like anyone (and should disclose it) | yes; must be locked/vested on-chain and disclosed |
| Liquidity | bonding curve, then migration to a DEX pool when the curve completes (pump.fun's rules) | we provide SOL + tokens; LP should be burned or locked |
| Mint/freeze authority | handled by pump.fun (revoked) | must be revoked by us after minting |
| Tables below apply? | **No.** The CPMM model does not describe a bonding curve | **Yes** |

## 2. Scenarios for path B (1B supply)

`npx tsx scripts/ozrn-scenarios.ts` regenerates this section.

<!-- GENERATED:START -->
Assumptions: supply 1,000,000,000; pool fee 0.25%; SOL = $150 (illustrative only); hypothetical flow of 100 SOL bought and 60 SOL sold across 200 trades, scaled ×0.5/×1.5, ×1/×1 and ×2/×0.5 by the conservative, balanced and aggressive scenarios. Creator and team vest linearly; marketing and community count as unlocked at launch. That is the simulator's model and the *worst case* for sell pressure if those buckets are in fact locked.

### S1. Community-heavy, long vesting

Allocation: creator/treasury 10% · team 10% · marketing 10% · community (incl. liquidity) 70% · vesting 24 months.

| Pool at launch | Price (SOL) | Circulating at launch | Market cap | FDV | Pool / MC | 1 SOL buy impact | 10 SOL buy impact | Supply needed to drain 50% of pool | Insiders could drain 50%? | Conservative / balanced / aggressive | Warnings |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 50 SOL + 200M OZRN | 2.500e-7 | 800M (80%) | 200 SOL ($30,000) | 250 SOL ($37,500) | 50% | 4.03% | 43.94% | 20.1% | no | -94.6% / +225.1% / +1,828.4% | sellPressure |
| 200 SOL + 200M OZRN | 1.000e-6 | 800M (80%) | 800 SOL ($120,000) | 1,000 SOL ($150,000) | 50% | 1% | 10.24% | 20.1% | no | -35.8% / +44% / +241.7% | none |

Circulating supply over time: month 0: 80% · month 6: 85% · month 12: 90% · month 24: 100%.

### S2. Balanced treasury, 36-month vesting

Allocation: creator/treasury 15% · team 15% · marketing 15% · community (incl. liquidity) 55% · vesting 36 months.

| Pool at launch | Price (SOL) | Circulating at launch | Market cap | FDV | Pool / MC | 1 SOL buy impact | 10 SOL buy impact | Supply needed to drain 50% of pool | Insiders could drain 50%? | Conservative / balanced / aggressive | Warnings |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 50 SOL + 200M OZRN | 2.500e-7 | 700M (70%) | 175 SOL ($26,250) | 250 SOL ($37,500) | 57.1% | 4.03% | 43.94% | 20.1% | yes | -94.6% / +225.1% / +1,828.4% | insiderDrain, sellPressure |
| 200 SOL + 200M OZRN | 1.000e-6 | 700M (70%) | 700 SOL ($105,000) | 1,000 SOL ($150,000) | 57.1% | 1% | 10.24% | 20.1% | yes | -35.8% / +44% / +241.7% | insiderDrain |

Circulating supply over time: month 0: 70% · month 6: 75% · month 12: 80% · month 24: 90% · month 36: 100%.

### S3. Counter-example: insider-heavy, short vesting

Allocation: creator/treasury 15% · team 25% · marketing 10% · community (incl. liquidity) 50% · vesting 6 months.

| Pool at launch | Price (SOL) | Circulating at launch | Market cap | FDV | Pool / MC | 1 SOL buy impact | 10 SOL buy impact | Supply needed to drain 50% of pool | Insiders could drain 50%? | Conservative / balanced / aggressive | Warnings |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 50 SOL + 200M OZRN | 2.500e-7 | 600M (60%) | 150 SOL ($22,500) | 250 SOL ($37,500) | 66.7% | 4.03% | 43.94% | 20.1% | yes | -94.6% / +225.1% / +1,828.4% | highConcentration, insiderDrain, sellPressure |
| 200 SOL + 200M OZRN | 1.000e-6 | 600M (60%) | 600 SOL ($90,000) | 1,000 SOL ($150,000) | 66.7% | 1% | 10.24% | 20.1% | yes | -35.8% / +44% / +241.7% | highConcentration, insiderDrain |

Circulating supply over time: month 0: 60% · month 6: 100% · month 12: 100%.

<!-- GENERATED:END -->


### How to read the tables

- **The same pool behaves the same in every allocation.** Pool depth, not the allocation, sets price impact: a 1 SOL
  buy moves a 50 SOL pool about 4%, and a 200 SOL pool about 1%.
- **Pool / MC is high in every row.** That is because the simulator counts the whole community bucket as circulating
  at launch. In reality most of it would sit in a treasury or rewards contract, so circulating supply is lower and the
  ratio is better.
- **The 50 SOL pool fails the conservative flow badly (−94.6%).** With heavy selling against a thin pool, the price
  collapses. This is the strongest argument for deeper liquidity, or for path A.
- **"Insiders could drain 50%" turns to "yes" once creator + team reaches 30%** (S2, S3): about 20% of supply sold into
  the pool removes half of its SOL. Long vesting limits how much of that can be sold early; S3's 6 months does not.
- **S3 is shown as what to avoid:** 40% insiders and 6-month vesting trigger every concentration warning.

### Recommendation (the owner decided otherwise on the team lock; the rest is open)

- Keep creator + team at or below 20% with at least 24 months of linear vesting and a cliff, and publish the vesting
  contract addresses.
- Seed the pool with as much SOL as can be afforded (100–200 SOL), and **burn or lock the LP tokens** on-chain.
- Lock marketing and community/treasury buckets in the same audited vesting tool, with published release schedules.
- **Use an existing, widely used and audited vesting/lock program** (for example Streamflow or Jupiter Lock) instead
  of writing a new one. A new vesting program would need its own audit. Check each tool's current fees, audits and
  terms before choosing; this document has not verified them.

## 3. Token Creator review (for minting $OZRN on path B)

Reviewed: `src/lib/solana/token-builder.ts`, `src/app/api/tokens/prepare`, the Token Creator UI.

- **Good:**
  - Supply is minted once, to the creator's own token account, in the same transaction that creates the mint.
  - Revoking mint and freeze authority is an explicit choice, and so is immutable metadata.
  - Inputs are validated: name ≤ 32 bytes, symbol ≤ 10 bytes, https URI, decimals 0–9, supply ≤ u64.
  - Fees are shown and consented to before signing.
  - The server never signs or holds keys.
  - Token-2022 is used only with the metadata pointer: no transfer fee, hook or permanent delegate.
- **For $OZRN, choose:**
  - classic **SPL Token**, because the OZRAN launchpad program supports SPL Token only and every DEX and wallet supports it;
  - decimals 6 or 9. 1B × 10⁹ = 10¹⁸ still fits in u64.
- **Gaps (none blocking):**
  - Metadata is uploaded through OZRAN storage, and the URI is only as permanent as that storage. For $OZRN, prefer a permanent host (for example Arweave) and set immutable metadata only after checking it.
  - The creator UI does not batch the allocation transfers. They are done by the vesting tool.

## 4. Mint checklist, path B (owner approval required at every step marked ⚠)

Rewritten on 2026-12-27 after an exact trial. The owner does every signature. Nobody else needs a key, and nobody asks for one.

**Ready:** the picture (`https://ozran.ir/token/ozrn.png`, 512 × 512), the Token Creator, the check after the mint
(`scripts/check-ozrn-mint.mts`), the tool that makes the name file part of the release (`scripts/pin-token-metadata.mjs`), and the
page `/ozran`, tried in its mode for an existing token.

**Tried with these exact values:** simulated on Mainnet without a signature (6 and 9 decimals: no error, 752 of 1232 bytes, about 0.0132
SOL of network and Metaplex costs plus the platform fee of 0.05 SOL, which goes to the project's own fee wallet), and carried out in
LiteSVM: exactly 1,000,000,000, nobody can add, freeze or rename. Not tried: a real signature on Mainnet.
Again on 2026-12-28, through the live site's own network address with the site's own code: 30 of 30 creations with these values, and
steps 6 and 8 (make permanent, pool), reached the point where the wallet asks (after BUG-144 was corrected). Tokens strangers had just
created on Mainnet were read correctly by the server's check, both token types.

1. ⚠ Owner decides: pool size and place, LP burn or lock, a cliff, the lock tool, the wallet that makes the token. (Supply,
   allocation and 24 months: decided 2026-12-27; confirm once more.)
2. ⚠ Mainnet token creation is open (variables `ENABLE_MAINNET` and `MAINNET_SERVICES`, set by the owner).
3. ⚠ Create, `https://ozran.ir/en/app/create`, network Mainnet:

   | Field | Value |
   |---|---|
   | Type | SPL Token |
   | Name, symbol | `OZRAN`, `OZRN` |
   | Decimals | 6 |
   | Supply | `1000000000` |
   | Picture address | `https://ozran.ir/token/ozrn.png` |
   | Website, X, Telegram | the official links on `/ozran` |
   | Give up the right to create more | on |
   | Give up the right to freeze | on |
   | Make the metadata permanent | **off** for now: a wrong letter could not be corrected afterwards. Step 6 does it |

   Press Create once. If the page closes, open it again and press Create: it first asks about the token already sent (BUG-131).
4. `npx tsx scripts/check-ozrn-mint.mts <mint>`: every line OK, the last one LATER. Any WRONG: stop, tell nobody the address.
5. `node scripts/pin-token-metadata.mjs <address of the file, printed by step 4>`, commit, deploy. The name file then no longer needs the
   database. It still needs the domain: **whoever lets `ozran.ir` expire loses the name file and picture of the token.** Permanent storage
   (Arweave) would remove that, costs money and is the owner's choice; it must be chosen before step 6.
6. ⚠ My tokens, the token, "make permanent". Repeat step 4: no LATER left.
7. ⚠ Lock the treasury share, 24 equal monthly parts, and publish the address. Move the team share to its own wallet.
8. ⚠ Create the pool, then burn or lock the LP, and publish both transactions.
   Besides the SOL that goes into the pool it costs about 0.166 SOL: 0.15 to Raydium and 0.0156 for accounts and network. With 0.4 SOL in the pool:
   0.566 SOL in all. The page shows the total before the wallet asks.
9. ⚠ Set the GitHub variable `OZRN_MINT`, deploy, look at `/ozran`. Update the roadmap items "Token Hub" and "Token launch", which say that no
   token exists.
10. ⚠ `"OZRN_TRADING_ENABLED": "true"` in `wrangler.jsonc` and a deploy open Buy and Sell on `/ozran`, once all other checks there pass.
11. Announce only through official channels, with the full address. Never say "listed on an exchange" before it is.

Legal (not a conclusion): token sales and allocations may be regulated in the owner's and users' jurisdictions. Get
qualified legal advice before step 1 (see docs/MAINNET_READINESS_REPORT.md).
