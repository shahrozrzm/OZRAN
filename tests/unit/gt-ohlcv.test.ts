import { describe, expect, it } from "vitest";
import { gtOhlcvUrl, parseGtOhlcv } from "@/lib/market/gt-ohlcv";

const POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
const MINT = "So11111111111111111111111111111111111111112";

describe("GeckoTerminal OHLCV helpers", () => {
  it("builds the public URL for a timeframe", () => {
    expect(gtOhlcvUrl(POOL, "4h", MINT)).toBe(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${POOL}/ohlcv/hour?aggregate=4&limit=300&currency=usd&token=${MINT}`);
    expect(gtOhlcvUrl(POOL, "1d")).toContain("/ohlcv/day?aggregate=1");
  });
  it("refuses anything that is not a base58 address or a known timeframe", () => {
    expect(() => gtOhlcvUrl("../../evil", "1h")).toThrow();
    expect(() => gtOhlcvUrl(POOL, "1h", "x?y=1")).toThrow();
    expect(() => gtOhlcvUrl(POOL, "1w")).toThrow();
  });
  it("parses rows oldest first and drops malformed ones", () => {
    const body = { data: { attributes: { ohlcv_list: [[200, 2, 3, 1, 2.5, 10], [100, 1, 2, 0.5, 1.5, 5], ["bad"], [300, 1, 1, 1, null, 1]] } } };
    expect(parseGtOhlcv(body)).toEqual([
      { time: 100, open: 1, high: 2, low: 0.5, close: 1.5, volume: 5 },
      { time: 200, open: 2, high: 3, low: 1, close: 2.5, volume: 10 },
    ]);
    expect(() => parseGtOhlcv({ data: {} })).toThrow();
  });
});
