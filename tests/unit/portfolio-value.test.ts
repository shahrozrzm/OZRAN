/** A portfolio whose prices could not be read is not worth nothing (BUG-140). */
import { expect, it } from "vitest";
import { fillFacts, sumValue } from "@/lib/portfolio-value";

it("adds what has a price, and says nothing when nothing has one", () => {
  expect(sumValue([10, null, 2.5])).toBe(12.5);
  expect(sumValue([null, null])).toBeNull();
  expect(sumValue([0])).toBe(0);
  expect(sumValue([])).toBe(0); // an empty wallet is worth nothing, and that is known
});

it("takes the price from the wallet that knows it, and never replaces one", () => {
  const none = { symbol: null, name: null, icon: null, priceUsd: null }, sol = { symbol: "SOL", name: "Solana", icon: null, priceUsd: 60 };
  expect(fillFacts({ ...none }, sol)).toEqual(sol);
  expect(fillFacts({ ...sol }, { ...sol, priceUsd: 61 }).priceUsd).toBe(60);
  expect(fillFacts({ ...sol }, none)).toEqual(sol);
});
