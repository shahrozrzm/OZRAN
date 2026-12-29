/** The market price a limit order is compared with, and offered by its "Market" button (BUG-127). No network calls. */
import { describe, expect, it, vi } from "vitest";
import { referencePrice } from "@/lib/trade/reference-price";

/** A market that pays `price` for one sell unit, in whole base units like the real one. */
const market = (price: number, sell: number, buy: number, least = 1) => vi.fn(async (amount: bigint) => {
  const out = BigInt(Math.floor((Number(amount) / 10 ** sell) * price * 10 ** buy));
  return out >= BigInt(least) ? out : null;
});

describe("referencePrice", () => {
  it("a cheap token gets its real price, not one rounded to half of it", async () => {
    const q = market(0.00000195039, 5, 6);
    const p = await referencePrice(q, 5, 6);
    expect(Math.abs(p! / 0.00000195039 - 1)).toBeLessThan(0.0001);
    expect(q.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it("a token with a price of its own needs one quote, for one unit", async () => {
    const q = market(61.25, 9, 6);
    expect(await referencePrice(q, 9, 6)).toBeCloseTo(61.25, 6);
    expect(q.mock.calls).toEqual([[1_000_000_000n]]);
  });

  it("an amount too small to be routed is made larger", async () => {
    const p = await referencePrice(market(0.0000000123, 6, 6, 50), 6, 6);
    expect(Math.abs(p! / 0.0000000123 - 1)).toBeLessThan(0.0001);
  });

  it("every price from 1e-9 to 1e6 comes out within 0.01 percent", async () => {
    for (let e = -9; e <= 6; e++) {
      const real = 1.2345 * 10 ** e;
      const p = await referencePrice(market(real, 9, 9), 9, 9);
      expect(Math.abs(p! / real - 1), `1e${e}`).toBeLessThan(0.0001);
    }
  });

  it("a token without decimals is not asked for by the hundred thousand", async () => {
    const q = market(3, 9, 0);
    expect(await referencePrice(q, 9, 0)).toBe(3);
    expect(q).toHaveBeenCalledTimes(1);
  });

  it("no usable answer is no price, and a failed quote is not hidden", async () => {
    expect(await referencePrice(async () => null, 6, 6)).toBeNull();
    await expect(referencePrice(async () => { throw new Error("busy"); }, 6, 6)).rejects.toThrow("busy");
  });
});
