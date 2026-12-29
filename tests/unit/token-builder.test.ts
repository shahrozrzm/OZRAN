import { describe, expect, it } from "vitest";
import { parseAmount, validatePlan, type TokenPlan } from "@/lib/solana/token-builder";

describe("parseAmount", () => {
  it("converts decimal strings to base units without floating point", () => {
    expect(parseAmount("1", 6)).toBe(1_000_000n);
    expect(parseAmount("1,000,000.5", 6)).toBe(1_000_000_500_000n);
    expect(parseAmount("0.000001", 6)).toBe(1n);
    expect(parseAmount("18446744073709.551615", 6)).toBe(18_446_744_073_709_551_615n);
  });
  it("rejects malformed input or excess precision", () => {
    for (const v of ["0,1", "0,100", "1,5", "12,34", "1,0000"]) expect(parseAmount(v, 6), v).toBeNull(); // never 1, 100 or 15
    expect(parseAmount("1.0000001", 6)).toBeNull();
    expect(parseAmount("-1", 6)).toBeNull();
    expect(parseAmount("1e6", 6)).toBeNull();
    expect(parseAmount("", 6)).toBeNull();
    expect(parseAmount("1.5", 0)).toBeNull();
  });
});

describe("validatePlan", () => {
  const ok: TokenPlan = { program: "SPL_TOKEN", name: "Name", symbol: "SYM", uri: "https://x.y/m.json", decimals: 6, supplyBaseUnits: 1n, revokeMint: false, revokeFreeze: false, immutableMetadata: false };
  it("accepts a valid plan", () => expect(validatePlan(ok)).toEqual([]));
  it("enforces Metaplex byte limits, not character counts", () => {
    expect(validatePlan({ ...ok, name: "x".repeat(33) })).toContain("name");
    expect(validatePlan({ ...ok, symbol: "币币币币" })).toContain("symbol"); // 12 bytes
  });
  it("rejects zero supply, bad decimals and non-https URIs", () => {
    expect(validatePlan({ ...ok, supplyBaseUnits: 0n })).toContain("supply");
    expect(validatePlan({ ...ok, decimals: 10 })).toContain("decimals");
    expect(validatePlan({ ...ok, uri: "http://x.y/m.json" })).toContain("uri");
  });
});
