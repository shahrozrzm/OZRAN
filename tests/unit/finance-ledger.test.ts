import { describe, expect, it } from "vitest";
import { endOfUtcDay, formatMoney, parseMoney, periodRange, summarize } from "@/lib/finance/ledger";

describe("money parsing", () => {
  it("parses exact decimals per currency", () => {
    expect(parseMoney("12.5", "USD")).toBe(1250n);
    expect(parseMoney("0.000000001", "SOL")).toBe(1n);
    expect(parseMoney("3", "SOL")).toBe(3_000_000_000n);
  });
  it("refuses zero, negatives, too many decimals and junk", () => {
    for (const s of ["0", "-1", "1.234", "1e3", "abc", "", "1.", " "]) expect(parseMoney(s, "USD")).toBeNull();
    expect(parseMoney("1.0000000001", "SOL")).toBeNull();
  });
  it("round-trips through formatMoney", () => {
    for (const [s, c] of [["12.5", "USD"], ["0.01", "USD"], ["7", "SOL"], ["0.123456789", "SOL"]] as const) expect(formatMoney(parseMoney(s, c)!, c)).toBe(s);
    expect(formatMoney(-150n, "USD")).toBe("-1.5");
    expect(formatMoney(0n, "SOL")).toBe("0");
  });
});

describe("periods", () => {
  const now = new Date("2026-08-17T10:00:00Z");
  it("computes UTC starts", () => {
    expect(periodRange("month", now).from?.toISOString()).toBe("2026-08-01T00:00:00.000Z");
    expect(periodRange("quarter", now).from?.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    expect(periodRange("year", now).from?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(periodRange("30d", now).from?.toISOString()).toBe("2026-07-18T10:00:00.000Z");
    expect(periodRange("all", now).from).toBeNull();
    // An expense dated today (stored at 12:00 UTC) stays inside the period in the morning too.
    expect(endOfUtcDay(new Date("2026-12-12T06:14:00Z")).toISOString()).toBe("2026-12-12T23:59:59.999Z");
  });
});

describe("summarize", () => {
  it("excludes voided rows, keeps currencies apart, nets SOL only", () => {
    const s = summarize(5_000_000_000n, [
      { currency: "USD", amount: 2_000n, category: "hosting", voidedAt: null },
      { currency: "SOL", amount: 1_000_000_000n, category: "rpc", voidedAt: null },
      { currency: "SOL", amount: 9_000_000_000n, category: "rpc", voidedAt: new Date() },
    ]);
    expect(s).toMatchObject({ expensesUsdCents: 2_000n, expensesLamports: 1_000_000_000n, netLamports: 4_000_000_000n, count: 2 });
    expect(s.byCategory.rpc).toEqual({ USD: 0n, SOL: 1_000_000_000n });
  });
  it("takes what was paid back to customers off the net result", () => {
    expect(summarize(5_000_000_000n, [{ currency: "SOL", amount: 1_000_000_000n, category: "rpc", voidedAt: null }], 500_000_000n).netLamports).toBe(3_500_000_000n);
    expect(summarize(0n, [], 7n).netLamports).toBe(-7n);
  });
});
