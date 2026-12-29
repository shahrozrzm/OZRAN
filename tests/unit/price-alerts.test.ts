import { describe, expect, it } from "vitest";
import { cronKey, directionFor, isTriggered } from "@/lib/alerts/rules";

describe("price alert rules", () => {
  it("derives direction from the live price and refuses no-op targets", () => {
    expect(directionFor(120, 100)).toBe("above");
    expect(directionFor(80, 100)).toBe("below");
    expect(directionFor(100, 100)).toBeNull();
    expect(directionFor(-1, 100)).toBeNull();
    expect(directionFor(10, 0)).toBeNull();
  });
  it("fires only when the target is crossed, never on missing prices", () => {
    expect(isTriggered("above", 120, 119.99)).toBe(false);
    expect(isTriggered("above", 120, 120)).toBe(true);
    expect(isTriggered("below", 80, 79)).toBe(true);
    expect(isTriggered("below", 80, 81)).toBe(false);
    expect(isTriggered("below", 80, null)).toBe(false);
    expect(isTriggered("below", 80, Number.NaN)).toBe(false);
    expect(isTriggered("sideways", 80, 1)).toBe(false);
  });
  it("derives a stable, secret-dependent cron key", async () => {
    const a = await cronKey("s1");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await cronKey("s1")).toBe(a);
    expect(await cronKey("s2")).not.toBe(a);
  });
});
