import { describe, expect, it } from "vitest";
import { isOffensiveName } from "@/lib/market/moderation";

describe("isOffensiveName", () => {
  it("flags slurs, including spaced and leet spellings", () => {
    for (const n of ["nigga", "N I G G A", "N1GGA coin", "faggot", "kkk", "Heil Hitler"]) expect(isOffensiveName(n), n).toBe(true);
  });
  it("leaves ordinary names alone", () => {
    for (const n of ["Nigeria Coin", "Bonk", "Jupiter", "Raccoon", "Spice", "Fagus", "Pump", "Coinbase Wrapped BTC", "Snigglet"]) expect(isOffensiveName(n), n).toBe(false);
  });
});

import { safeHref } from "@/lib/utils";
describe("safeHref", () => {
  it("keeps http(s) and drops everything else", () => {
    expect(safeHref("https://ozran.xyz/a")).toBe("https://ozran.xyz/a");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(safeHref("not a url")).toBeNull();
    expect(safeHref(null)).toBeNull();
  });
});
