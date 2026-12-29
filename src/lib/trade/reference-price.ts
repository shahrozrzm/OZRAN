/**
 * The market price of one sell unit in the buy token, from live quotes.
 *
 * Quotes come in whole base units, so one unit of a cheap token is worth only one or two of them: 1 BONK gave "1", which
 * is 0.000001 USDC for a price of 0.00000195, and "at market" then offered it for half its price (BUG-127). So the amount
 * asked for grows until the answer has enough digits. `quote` gives null when there is no quote for so small an amount.
 */
export async function referencePrice(quote: (amount: bigint) => Promise<bigint | null>, sellDecimals: number, buyDecimals: number): Promise<number | null> {
  // Five digits are enough. A token with few decimals is asked for less, or the quote would be for a fortune.
  const enough = 10n ** BigInt(Math.max(0, Math.min(5, buyDecimals - 1)));
  let units = 1n;
  for (let i = 0; i < 4; i++) {
    const out = await quote(10n ** BigInt(sellDecimals) * units);
    if (out !== null && out >= enough) return Number(out) / 10 ** buyDecimals / Number(units);
    units *= out ? 10n ** BigInt(enough.toString().length - out.toString().length + 1) : 1_000n;
  }
  return null; // too rough to be called a market price
}

/** Above this many percent of loss against the market a trade needs its own yes. */
export const LOSS_NEEDS_YES_PCT = 5;
