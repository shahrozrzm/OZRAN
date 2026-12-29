import { describe, expect, it } from "vitest";
import { csvCell } from "@/lib/server/csv";

describe("csvCell", () => {
  it("neutralises formula cells", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1+1")).toBe(`"'+1+1"`);
    expect(csvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(csvCell("-2+3")).toBe(`"'-2+3"`);
  });
  it("keeps plain values and numbers", () => {
    expect(csvCell("SOL")).toBe(`"SOL"`);
    expect(csvCell("-1.5")).toBe(`"-1.5"`);
    expect(csvCell(undefined)).toBe(`""`);
  });
});
