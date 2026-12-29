# $OZRN on pump.fun: what is ready, and the launch day

**On hold since 2026-12-27.** pump.fun's terms of 4 December 2026 were read: they exclude a list of countries, directly and through
other people. The place and the date of the launch are open again, and `/ozran` and the roadmap say so. Nothing below is a plan
until the owner decides, with legal advice. Any other launch service needs the same reading of its terms first.

Status on 2026-12-26: live since 15:03 UTC (`6c57a80`). **The token does not exist.** Only the owner creates it,
with their own wallet. No part of OZRAN creates, buys or sells $OZRN.

This launch does not depend on OZRAN's own Mainnet programs. They stay off, and so do Buy and Sell on `/ozran`: the page links
to pump.fun instead.

## 1. What the site shows

| | Before (no address set) | After (`OZRN_MINT` set and deployed) |
|---|---|---|
| Address | "Not published yet" | The whole address, with copy and explorer. A shortened one cannot be compared, and fakes imitate its ends |
| Launch | "Launch place and date: not decided", three steps, no date, no link | "Open on pump.fun", the share of the curve sold, or "sold out" |
| Liquidity | "Not yet launched" | While the curve sells: says that a pool comes later. After it: the pools, without the finished curve |
| Buy and Sell | Locked | Locked, with the pump.fun button in their place |

The state is read from Mainnet: the `BondingCurve` account of the mint (`src/lib/server/pump.ts`), as described in
[pump-public-docs](https://github.com/pump-fun/pump-public-docs). It never opens trading: the nine checks in
`OZRAN_TOKEN_HUB.md` are unchanged. If it cannot be read, the page says so. If the token was not created on pump.fun, the
section disappears.

**Tested** with local builds that used two real tokens of other people, one still on the curve and one sold out (phone and
desktop pictures, no page errors), and with unit tests on their real account data. **Not tested:** $OZRN itself.

## 2. What was seen on real tokens

Four tokens read from Mainnet on 2026-12-26: Token-2022, 6 decimals, 1,000,000,000 created (less when holders burn), and nobody
holds the right to create more, to freeze, or to change the name. So **name, symbol, picture and links cannot be corrected
afterwards.** A new curve sells 793,100,000 tokens; the rest goes to the pool when the curve is sold out.

Fees, the SOL needed to sell out a curve and pump.fun's screens change. Read them on pump.fun on the day.

## 3. Before the day (owner)

1. Read pump.fun's terms, including the countries it does not serve, and take legal advice where needed. They could not be read
   from the build environment.
2. Decide: does the team buy at launch, how much, and from which wallet. Publish it. The site says that the team gets tokens
   only by buying them on the curve.
3. Use a wallet that holds only what the launch needs, with its recovery phrase stored offline.
4. Decide the website link for the token. It can never be changed: use `ozran.ir` only if it already opens the site; the
   present address keeps working either way.
5. Done on 2026-12-26: the pages of this guide are live, before the token exists.

## 4. The day

1. On pump.fun, opened by typing the address: name `OZRAN`, symbol `OZRN` (the site checks this symbol), the picture, the
   description, website, X, Telegram. Check every letter: nothing can be changed later.
2. Copy the token's address from pump.fun and compare it with the one in the wallet.
3. GitHub → repository → Settings → Secrets and variables → Actions → Variables: `OZRN_MINT` = the address.
4. Approve the deploy. It takes about 7-10 minutes; if the image download of its test database fails
   ("Data limit exceeded", seen on 2026-12-26), start it again.
5. On `/ozran`, compare the whole address with the wallet and open the pump.fun button.
6. Only now post the announcement on the site (Admin → Content, topic Token), X and Telegram, all with the same address.

Fakes with the same name appear within minutes. Until step 6 answer every question with: "the address is only on /ozran".

## 5. If something goes wrong

- Wrong address on the site: remove or correct `OZRN_MINT` and deploy. Without it the page is back to "not launched".
- Wrong name, symbol or picture on the token: it cannot be changed. Say so publicly before anything else.
- pump.fun or a data provider is down: the page says what it could not read. Nothing has to be done.

## 6. Open

- Tokenomics: since 2026-12-27 the hub shows the owner's plan with shares for treasury and team. **A pump.fun launch
  has no such shares**: if this path is ever taken, that section must be changed first.
- The uses of $OZRN on the platform are all "not available". Do not advertise any of them.
