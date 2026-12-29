/** Currencies prices can be shown in. Market data is in US dollars; other currencies are converted with a daily-moving public rate. */
export const CURRENCIES = ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "JPY", "CNY", "KRW", "INR", "TRY", "RUB", "AED", "SAR", "BRL"] as const;
export type Currency = (typeof CURRENCIES)[number];
export type FxRates = { rates: Partial<Record<Currency, number>>; fetchedAt: string };

/** Units of each currency per US dollar, from CoinGecko's list of values per bitcoin. Odd or missing values are left out. */
export function ratesPerUsd(perBtc: Record<string, { value?: unknown } | undefined>): FxRates["rates"] {
  const good = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
  const usd = perBtc.usd?.value;
  if (!good(usd)) throw new Error("No US dollar rate in the response");
  return Object.fromEntries(CURRENCIES.flatMap((c) => { const v = perBtc[c.toLowerCase()]?.value; return c !== "USD" && good(v) ? [[c, v / usd]] : []; }));
}
