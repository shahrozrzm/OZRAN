import { describe, expect, it } from "vitest";
import { plainDecimal, plainNumber } from "@/lib/number-input";
import { alertUsd } from "@/lib/alerts/rules";
import { csvCell } from "@/lib/csv-cell";

describe("very small prices (BUG-074)", () => {
  it.each([[1.5e-10, "0.00000000015"], [1.23456789e-7, "0.000000123457"], [0.05, "0.05"], [150.123456, "150.123"], [1500000, "1500000"], [0, "0"]])("%s → %s", (v, want) => {
    expect(plainNumber(v)).toBe(want);
  });
  it("a price put into an amount field stays the same price", () => {
    for (const v of [1.5e-10, 2.5e-9, 1.234e-7, 0.00012]) {
      const typed = plainDecimal(plainNumber(v, 8)).replace(/[^\d.]/g, "");
      expect(Number(typed)).toBeCloseTo(v, 20);
    }
  });
  it("nothing is written for what is not a number", () => expect([plainNumber(NaN), plainNumber(Infinity)]).toEqual(["", ""]));
  it("the text of an alert names the real price", () => {
    expect(alertUsd(1.5e-10)).toBe("$0.00000000015");
    expect(alertUsd(0.1)).toBe("$0.1");
    expect(alertUsd(1234.567)).toBe("$1,234.57");
  });
});

describe("CSV of the market list", () => {
  it("a token named like a formula is text; a number written with an exponent stays a number", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell(-1.2e-7)).toBe(`"-1.2e-7"`);
    expect(csvCell("-1e5+A1")).toBe(`"'-1e5+A1"`);
  });
});
