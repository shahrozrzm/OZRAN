/** What a list of holdings is worth, for the portfolio. Pure: unit-tested. */

/**
 * The sum of what has a price; null when there is something but nothing of it has one. "$0" would tell a person whose
 * prices could not be read that the money is gone (BUG-140).
 */
export function sumValue(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v != null);
  return values.length && !known.length ? null : known.reduce((s, v) => s + v, 0);
}

type Facts = { symbol: string | null; name: string | null; icon: string | null; priceUsd: number | null };

/** Each wallet is read on its own, so one may know the price or the name of a token that another could not get. */
export function fillFacts<T extends Facts>(into: T, from: Facts): T {
  into.symbol ??= from.symbol; into.name ??= from.name; into.icon ??= from.icon; into.priceUsd ??= from.priceUsd;
  return into;
}
