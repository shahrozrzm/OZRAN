import { describe, expect, it } from "vitest";
import { capBuy, dayKey, DEFAULT_BOT, screenMint, screenQuote, screenSignal } from "@/lib/copy-trade/bot";

const sig = (o: Partial<{ signature: string; blockTime: number | null; side: "buy" | "sell" }> = {}) => ({ signature: "s1", blockTime: 1_000, side: "buy" as const, suggestedLamports: "100000000", ...o });
const ctx = { nowSec: 1_060, startedAtSec: 900, seen: new Set<string>() };

describe("copy bot rules", () => {
  it("passes a fresh buy", () => expect(screenSignal(sig(), DEFAULT_BOT, ctx)).toBeNull());
  it("ignores duplicates and history from before the start", () => {
    expect(screenSignal(sig(), DEFAULT_BOT, { ...ctx, seen: new Set(["s1"]) })).toBe("seen");
    expect(screenSignal(sig({ blockTime: 800 }), DEFAULT_BOT, ctx)).toBe("beforeStart");
    expect(screenSignal(sig({ blockTime: null }), DEFAULT_BOT, ctx)).toBe("beforeStart");
  });
  it("skips sells in buy-only mode and stale trades", () => {
    expect(screenSignal(sig({ side: "sell" }), DEFAULT_BOT, ctx)).toBe("side");
    expect(screenSignal(sig({ side: "sell" }), { ...DEFAULT_BOT, sides: "both" }, ctx)).toBeNull();
    expect(screenSignal(sig(), { ...DEFAULT_BOT, maxAgeSec: 30 }, ctx)).toBe("stale");
  });
  it("checks mint and freeze authorities", () => {
    expect(screenMint({ mintAuthority: "x", freezeAuthority: null }, DEFAULT_BOT)).toBe("mintAuthority");
    expect(screenMint({ mintAuthority: null, freezeAuthority: "x" }, DEFAULT_BOT)).toBe("freezeAuthority");
    expect(screenMint({ mintAuthority: "x", freezeAuthority: "x" }, { ...DEFAULT_BOT, skipMintAuthority: false, skipFreezeAuthority: false })).toBeNull();
  });
  it("treats an unknown price impact as unsafe", () => {
    expect(screenQuote({ priceImpactPct: null }, DEFAULT_BOT)).toBe("noQuote");
    expect(screenQuote({ priceImpactPct: Number.NaN }, DEFAULT_BOT)).toBe("noQuote");
    expect(screenQuote({ priceImpactPct: 5 }, DEFAULT_BOT)).toBe("impact");
    expect(screenQuote({ priceImpactPct: 0.4 }, DEFAULT_BOT)).toBeNull();
  });
  it("caps buys at what is left of the daily limit", () => {
    expect(capBuy(300_000_000n, 0n, DEFAULT_BOT)).toBe(300_000_000n);
    expect(capBuy(300_000_000n, 800_000_000n, DEFAULT_BOT)).toBe(200_000_000n);
    expect(capBuy(300_000_000n, 999_500_000n, DEFAULT_BOT)).toBeNull();
  });
  it("resets the cap by UTC day", () => expect(dayKey(Date.UTC(2026, 11, 4, 23, 59))).toBe("2026-12-04"));
});
