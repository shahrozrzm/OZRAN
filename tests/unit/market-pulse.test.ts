import { describe, expect, it } from "vitest";
import { pulseIndex } from "@/lib/market/pulse";

describe("market pulse", () => {
  it("is neutral for a flat, balanced market", () => {
    expect(pulseIndex({ gainers: 50, losers: 50, medianChange24h: 0 })).toEqual({ index: 50, zone: "neutral", breadth: 0.5 });
  });
  it("saturates at the extremes and clamps the median", () => {
    expect(pulseIndex({ gainers: 100, losers: 0, medianChange24h: 40 })?.index).toBe(100);
    expect(pulseIndex({ gainers: 0, losers: 100, medianChange24h: -40 })?.zone).toBe("veryWeak");
    expect(pulseIndex({ gainers: 70, losers: 30, medianChange24h: 3 })?.zone).toBe("strong");
  });
  it("returns null without data", () => {
    expect(pulseIndex({ gainers: 0, losers: 0, medianChange24h: 1 })).toBeNull();
    expect(pulseIndex({ gainers: 3, losers: 1, medianChange24h: null })).toBeNull();
  });
});
