import { describe, expect, it } from "vitest";
import { ratesPerUsd } from "@/lib/currencies";
import { formatMoney, formatNumber, formatPct, formatUsd } from "@/lib/utils";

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
  it("keeps short amounts in reading order for Persian and Arabic, also inside left-to-right cells (BUG-087)", () => {
    const [open, close] = ["\u2067", "\u2069"];
    const money = formatUsd(26_030_000, "fa", { compact: true }).replaceAll("\u200e", "");
    expect(money).toBe(`${open}۲۶٫۰۳\u00a0میلیون\u00a0$${close}`);
    expect(formatUsd(-26_030_000, "fa", { compact: true })).toMatch(/^\u2067\u200e?[−-].*۲۶٫۰۳\u00a0میلیون\u00a0\$\u2069$/);
    expect(formatNumber(92_400, "fa", { compact: true })).toMatch(/^\u2067۹۲٫۴\s?هزار\u2069$/);
    expect(formatUsd(26_030_000, "ar", { compact: true }).startsWith(open)).toBe(true);
    // Other languages, and full amounts, are unchanged.
    expect(formatUsd(26_030_000, "en", { compact: true })).toBe("$26.03M");
    expect(formatNumber(92_400, "en", { compact: true })).toBe("92.4K");
    expect(formatNumber(9_240, "fa", { compact: true })).toBe("۹٬۲۴۰");
  });
  it("puts the plus sign on the same side as the minus sign in right-to-left text (BUG-087)", () => {
    expect(formatPct(8786.4, "fa")).toBe("\u200e+۸٬۷۸۶٫۴%");
    expect(formatPct(-72.08, "fa").startsWith("\u200e")).toBe(true);
    expect(formatPct(5, "en")).toBe("+5%");
  });
});
