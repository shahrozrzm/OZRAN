import { describe, expect, it } from "vitest";
import { gtOhlcvUrl, parseGtOhlcv, toWeekly } from "@/lib/market/gt-ohlcv";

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
    expect(() => gtOhlcvUrl(POOL, "1M")).toThrow();
  });
  it("parses rows oldest first and drops malformed ones", () => {
    const body = { data: { attributes: { ohlcv_list: [[200, 2, 3, 1, 2.5, 10], [100, 1, 2, 0.5, 1.5, 5], ["bad"], [300, 1, 1, 1, null, 1]] } } };
    expect(parseGtOhlcv(body)).toEqual([
      { time: 100, open: 1, high: 2, low: 0.5, close: 1.5, volume: 5 },
      { time: 200, open: 2, high: 3, low: 1, close: 2.5, volume: 10 },
    ]);
    expect(() => parseGtOhlcv({ data: {} })).toThrow();
  });
  it("builds weekly candles from daily ones, weeks starting on Monday (UTC)", () => {
    const day = (iso: string, o: number, h: number, l: number, c: number, volume: number) => ({ time: Date.parse(iso) / 1000, open: o, high: h, low: l, close: c, volume });
    // 2026-12-20 is a Sunday, 2026-12-21 a Monday.
    expect(toWeekly([day("2026-12-19", 1, 2, 0.5, 1.5, 10), day("2026-12-20", 1.5, 4, 1, 3, 5), day("2026-12-21", 3, 3.5, 2, 2.5, 7)])).toEqual([
      { ...day("2026-12-14", 1, 4, 0.5, 3, 15) },
      { ...day("2026-12-21", 3, 3.5, 2, 2.5, 7) },
    ]);
    expect(gtOhlcvUrl(POOL, "1w")).toContain("/ohlcv/day?aggregate=1&limit=1000");
  });
});
