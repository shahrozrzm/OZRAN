# Creator reputation

- **Code:** `src/lib/launchpad/reputation.ts` (pure, unit tested) and `creatorProfile` in `src/lib/server/curve-views.ts`.
- **API:** `GET /api/launchpad/creators/{wallet}?network=`, rate-limited to 60 per minute and cached for 30 s.
- **Page:** `/app/launchpad/creators/{wallet}`. It is linked from each curve and from the Trust Score.

## 1. No numeric score, on purpose

A number built from a few launches, or from data OZRAN cannot see (launches on other platforms, off-chain identity), would look more certain than it is. Instead, the profile shows four things:

**1. How much history exists.**

| Level | Meaning |
|---|---|
| `none` | no launches or projects on OZRAN |
| `limited` | some, but fewer than 3 migrated launches |
| `established` | at least 3 launches, at least 3 of them migrated |

**2. Signals.** Each signal has:
- a tone (positive, neutral, caution or negative);
- a value;
- a source: `chain` (OZRAN program accounts and events) or `platform` (OZRAN project records).

**3. Gaps.** The profile always lists what it cannot see:
- other launchpads;
- transfers outside the curve;
- off-chain identity.

**4. The facts themselves.** The creator's curves, OZRAN locks and listed projects.

## 2. Signals

| Signal | Tone | Source |
|---|---|---|
| launches | neutral | chain |
| migrated / launches | positive if any | chain |
| LP burned at migration (count) | positive | chain |
| LP still locked (count) | positive | chain |
| LP withdrawn after unlock (count) | caution | chain |
| creator sold X % of what they bought on their own curves | ≥ 80 % negative, ≥ 30 % caution | chain (curve trades only) |
| vesting locks created (count) | positive | chain |
| active liquidity locks (count) | positive | chain |
| projects listed / rejected / suspended | neutral / caution / negative | platform |

**Linking a wallet to projects.** Projects are linked only when exactly one OZRAN account has verified this wallet. Only approved projects are listed by name. Rejected or suspended ones count in the signals but are not shown.

**In the Trust Score.** The Trust Score uses three of these facts (suspension, own-curve selling, LP withdrawal) as the `creatorHistory` factor. No history is neutral there too. See `TRUST_SCORE.md`.

## 3. Feature status

| Item | Status |
|---|---|
| History level, signals with sources, gaps, no fabricated score | Implemented · Unit tested · e2e (profile page for the Devnet test creator) |
| Launches on other platforms | Not implemented (would need a full chain index; listed as a gap) |
