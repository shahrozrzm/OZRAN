import { afterEach, describe, expect, it, vi } from "vitest";
import { latinDigits, orderTotal, percentToBps, plainDecimal } from "@/lib/number-input";
import { deviceStore } from "@/lib/client/device-store";

describe("amounts typed on any keyboard (BUG-067)", () => {
  it.each([
    ["0,5", "0.5"], ["۰٫۵", "0.5"], ["۱۲٫۳۴", "12.34"], ["٠٫٢٥", "0.25"], ["۰.۵", "0.5"], ["۰,۵", "0.5"], [".5", "0.5"], [",5", "0.5"],
    ["1,000,000", "1000000"], ["1.000.000", "1000000"], ["1,234.5", "1234.5"], ["1.234,5", "1234.5"], ["1,234,567.891", "1234567.891"], ["۱٬۰۰۰٬۰۰۰", "1000000"], ["1 000,5", "1000.5"],
    ["1,000", "1.000"], ["0,001", "0.001"], ["1.5.", "1.5"], ["1.5.2", "1.52"], ["12", "12"], ["", ""], ["5.", "5."], ["abc", "abc"],
  ])("%s → %s", (raw, want) => expect(plainDecimal(raw)).toBe(want));
  it("typing one key at a time never makes the number larger than what is on screen", () => {
    const type = (keys: string) => [...keys].reduce((v, k) => plainDecimal(v + k), "");
    expect(type("0,05")).toBe("0.05");
    expect(type("۰٫۰۵")).toBe("0.05");
    expect(type("1.5.000")).toBe("1.5000");
    expect(type("1,000,000")).toBe("1.000000");
  });
  it("whole numbers and codes", () => expect(latinDigits("۱۲۳٤٥٦")).toBe("123456"));
});

describe("percentToBps and orderTotal", () => {
  it.each([["0.5", 50], ["۰٫۵", 50], ["2", 200], ["2.", 200], ["", null], ["0", null], ["51", null], ["abc", null], ["0.004", null]])("%s → %s", (raw, want) => expect(percentToBps(raw as string, 1, 5000)).toBe(want));
  it("the total of an order keeps every digit of a large amount", () => {
    expect(orderTotal(1_000_000_000n, "61.25", 9, 6)).toBe(61_250_000n);
    expect(orderTotal(123_456_789_012_345_678n, "3", 9, 9)).toBe(370_370_367_037_037_034n);
    expect(orderTotal(1n, "0.5", 0, 0)).toBe(1n); // to the nearest
    expect(orderTotal(1_000_000n, "2.", 6, 6)).toBe(2_000_000n);
    for (const bad of ["", ".", "1.2.3", "1e3", "-1"]) expect(orderTotal(1n, bad, 6, 6)).toBeNull();
  });
});

describe("storage that is blocked or full (BUG-069)", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("never throws and keeps the newest value until the page closes", () => {
    const kept = new Map([["a", "old"]]); let full = true;
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error("QuotaExceededError"); kept.set(k, v); }, removeItem: (k: string) => kept.delete(k) });
    deviceStore.setItem("a", "new");
    expect(deviceStore.getItem("a")).toBe("new"); // not the older value that is still stored
    full = false; deviceStore.setItem("a", "newer");
    expect([deviceStore.getItem("a"), kept.get("a")]).toEqual(["newer", "newer"]);
    deviceStore.removeItem("a"); expect(deviceStore.getItem("a")).toBeNull();
    vi.stubGlobal("localStorage", undefined);
    deviceStore.setItem("b", "1"); expect(deviceStore.getItem("b")).toBe("1"); deviceStore.removeItem("b");
  });
});
