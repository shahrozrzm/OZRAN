# Launchpad ranking and discovery

- **Code:** `src/lib/launchpad/ranking.ts` (pure, unit tested).
- **API:** `GET /api/launchpad/curves?network=&tab=&window=&q=&lpMode=&reviewed=&protected=&page=&pageSize=`.
- **Page:** `/app/launchpad/curves`.

## 1. Rules

1. **Popularity is ranked; safety is displayed, never ranked.** The safety signals are:
   - review status;
   - protection;
   - LP mode.

   They appear next to each item and can be used as **filters**. They never change an item's position inside a tab. A "safe-looking" token is never pushed up by OZRAN's own judgement.
2. **The criteria are published.** The API returns them with every response, and the page shows them as "Sorted by X → Y".
3. **Ties are deterministic.** A tie falls through to the next key, then to the address.

| Tab | Shows | Sorted by (in order) |
|---|---|---|
| Trending | active curves with at least one trade | volume (SOL, in the window) → traders → newest |
| New | active curves | newest |
| Graduating | active curves | progress to the threshold → volume |
| Graduated | every phase after active | migration time |
| Top traders | curves with traders | unique traders (in the window) → volume |

- **Windows** (trending and top traders): 1 h, 24 h, 7 d.
- **Filters:**
  - search by name, symbol, mint, curve or creator;
  - LP mode (burn or lock);
  - reviewed projects only (status `APPROVED`);
  - active protection only.
- **Page size:** 24 on the page; the API maximum is 50.

## 2. Sponsored placements

**Data model.** `SponsoredPlacement` records a target, network, start, end and note.

**How they appear.** Sponsored items:
- are **never part of a ranked list**;
- are returned separately (`sponsored`);
- are shown in their own strip, labelled **"Sponsored"**, with a note that sponsorship is paid and says nothing about safety.

**Status.**
- No admin screen or payment flow creates placements yet. A row can only be added in the database by an operator.
- Selling placements would need owner approval and terms, so it is **Not implemented**.
- No placement exists today.

## 3. Hidden curves

A curve can be hidden from discovery, for example for illegal content, by setting `hidden` on its row. Hidden curves stay readable by direct address, because the chain is public. This is a moderation tool, not a ranking input.

## 4. Feature status

| Item | Status |
|---|---|
| Tabs, windows, filters, search, pagination, published criteria | Implemented · Unit tested · e2e (criteria text, 400 on bad input) |
| Popularity separate from safety | Implemented · Unit tested (safety filters never reorder) |
| Sponsored strip, labelled | Implemented (display) · e2e (labelled, separate) |
| Selling sponsored placements | Not implemented · Requires owner action |
