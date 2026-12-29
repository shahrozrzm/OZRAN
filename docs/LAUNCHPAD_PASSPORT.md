# Launch Integrity Passport and Live Sale Room

What makes the OZRAN launchpad different: every sale proves its own state, live, from the chain. This works for any
sale created with the OZRAN program, including sales that are not listed in the directory.

## What the user sees

- **Live Sale Room**
  - Where: the "Live room" tab on a project, and `/app/launchpad/verify`.
  - A progress ring showing the raise against the hard cap, with the soft cap marked.
  - Counters that roll as values change, and a countdown.
  - A live feed of the sale's on-chain transactions. Each row shows the instruction (contribution, refund, claim,
    finalize, …), the wallet, the SOL moved and an explorer link.
  - A contributor-distribution panel: largest wallet, top-10 share, HHI and size buckets.
- **Integrity Passport**
  - A grade from A to D and a score out of 100, from 11 checks.
  - A SHA-256 fingerprint of the facts, and the slot they were read at.
- **Sale explorer:** every OZRAN sale on the network, with its grade (`/app/launchpad/verify`).
- **Launchpad hero:** network-wide numbers read from the chain: number of sales, total raised, contributions, average
  passport score.

## Checks (`src/lib/launchpad/passport.ts`)

| Key | Pass | Warn / fail | Weight |
|---|---|---|---|
| program | Sale account owned by the OZRAN launchpad program | — | 2 |
| deposit | Token vault ≥ tokens owed (at hard cap before finalization; unclaimed entitlement after) | fail if short. Info for cancelled sales and sales that missed the soft cap | 4 |
| mintAuthority | Revoked | warn if active | 3 |
| freezeAuthority | Revoked | warn if active | 2 |
| softCap | ≥ 20% of hard cap | warn below | 2 |
| walletCap | ≤ 5% of hard cap per wallet | warn ≤ 20%, fail above | 2 |
| vesting | — | info: TGE %, cliff, duration | 0 |
| guardian | No guardian key | info: it can only pause | 1 |
| concentration | Top-10 ≤ 50% (with ≥ 5 contributors) | warn ≤ 80%, fail above | 2 |
| refunds | Program-enforced refunds | — | 2 |
| paused | Not paused | warn when paused | 1 |

- **Score:** weighted share of checks passed. A warning counts half.
- **Grade:** A ≥ 90, B ≥ 75, C ≥ 60, otherwise D.
- **Critical cap:** a failed `deposit` or `mintAuthority` check caps the grade at D.

## Data sources and endpoints (all public, read-only, rate-limited)

- `GET /api/launchpad/passport?network=&sale=`
  - Reads the sale account, the mint (jsonParsed), the token-vault balance, every contribution account
    (`getProgramAccounts` filtered on discriminator + sale) and the slot.
  - Cached 30 s.
- `GET /api/launchpad/activity?network=&sale=`
  - Reads `getSignaturesForAddress` on the sale, then each transaction.
  - The instruction is decoded from its 8-byte discriminator. SOL moved is the quote-vault balance change.
  - Cached 12 s.
- `GET /api/launchpad/sales?network=`
  - Every sale account, matched by `dataSize = SALE_SIZE`, with its grade. Newest 12.
  - Cached 30 s.

**Limits, stated in the UI:**

- A passport is not an audit and not advice.
- It cannot see team identity, off-chain promises or market risk.
- After buyers claim, contribution receipts may be closed, so the size breakdown is no longer on-chain.

**Tests:**

- Unit: `tests/unit/launch-passport.test.ts`.
- E2E against real Devnet sales: `tests/e2e/sale-room.spec.ts`.
