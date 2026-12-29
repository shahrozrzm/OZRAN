import { describe, expect, it } from "vitest";
import { changePct, exitAlert } from "@/lib/copy-trade/exits";

describe("take-profit / stop-loss decision", () => {
  it("fires take-profit at or above the gain, stop-loss at or below the loss", () => {
    expect(exitAlert(100n, 150n, 5_000, 2_500)).toBe("tp");
    expect(exitAlert(100n, 149n, 5_000, 2_500)).toBeNull();
    expect(exitAlert(100n, 75n, 5_000, 2_500)).toBe("sl");
    expect(exitAlert(100n, 76n, 5_000, 2_500)).toBeNull();
  });
  it("respects alerts that are off, and ignores positions without a cost", () => {
    expect(exitAlert(100n, 1_000n, null, 2_500)).toBeNull();
    expect(exitAlert(100n, 1n, 5_000, null)).toBeNull();
    expect(exitAlert(0n, 1_000n, 100, 100)).toBeNull();
  });
  it("formats the change", () => {
    expect(changePct(100n, 152n)).toBe("+52.0");
    expect(changePct(1_000n, 745n)).toBe("-25.5");
    expect(changePct(100n, 100n)).toBe("0.0");
  });
});
