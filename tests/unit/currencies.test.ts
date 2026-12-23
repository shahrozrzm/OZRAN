import { describe, expect, it } from "vitest";
import { ratesPerUsd } from "@/lib/currencies";
import { formatMoney, formatUsd } from "@/lib/utils";

describe("display currency", () => {
  it("turns values per bitcoin into rates per dollar and leaves out odd ones", () => {
    expect(ratesPerUsd({ usd: { value: 50_000 }, eur: { value: 45_000 }, jpy: { value: 0 }, gbp: { value: "40000" }, xyz: { value: 1 } })).toEqual({ EUR: 0.9 });
    expect(() => ratesPerUsd({ eur: { value: 1 } })).toThrow();
    expect(() => ratesPerUsd({ usd: { value: Number.NaN } })).toThrow();
  });
  it("formats in the given currency and never invents a missing value", () => {
    expect(formatMoney(12.5, "EUR", "en")).toBe("€12.50");
    expect(formatUsd(12.5)).toBe("$12.50");
    expect(formatMoney(null, "EUR")).toBe("—");
  });
});
