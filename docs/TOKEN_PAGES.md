# Public token pages

`/token` lists well-known Solana tokens; `/token/<address>` shows one token's check, in all seven languages. They exist so that a person who searches for a token's name finds facts read from the chain.

## How it works

- `src/lib/token-pages.ts` holds the list. It is chosen by hand: verified, traded, asked about. No tokenized shares, lending receipts or gambling tokens. A page is no recommendation and cannot be bought.
- `scripts/refresh-token-checks.mts` runs OZRAN's own scanner over the list and writes `src/data/token-checks.json`. Every deployment runs it before the build. A token that cannot be read, or that comes back with less than before, keeps its last check and that check's date. The step never stops a deployment.
- The pages are built from that file (`dynamicParams = false`), so reading them makes no request to the database or the providers. Any other address is a 404.
- The Worker answers them from static files (`fastPage`). English pages take that way too when a request has neither a language cookie nor `Accept-Language`, which is how search engines ask.
- Each page has a picture of its own for sharing, `public/og/token/<address>.jpg`. It names the token and the questions, never a result, so it cannot go out of date.
- The list has a search by name, symbol or address. An address that is not in it leads to the live scanner.
- They are in `sitemap.xml` with the day of the check as `lastmod`.

## Rules for the texts

- Facts with a date, never "safe" or "scam" as a statement. The question is asked because people search for it; the answer says that no check can settle it.
- Holder share and liquidity change, so they are shown as of the check. What could not be read is left out.
- Every page says that OZRAN has no connection with the token.

## Limits

- A check is as old as the last deployment. "Check again now" opens the live scanner.
- Whether and where a search engine shows the pages is its decision and takes weeks.
- More tokens mean more files and a longer build: 60 tokens add about 420 pages.

## Adding or removing a token

Change the list, run `NODE_OPTIONS=--conditions=react-server npx tsx scripts/refresh-token-checks.mts`, then `node scripts/og-token-images.cjs` for the pictures and `npx vitest run tests/unit/token-pages.test.ts tests/unit/page-meta.test.ts`. Without `HELIUS_API_KEY` the holder share stays unread; the next deployment fills it in.
