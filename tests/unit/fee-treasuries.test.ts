import { describe, expect, it } from "vitest";
import { agreedFee, assertBakedTreasury, bakedFeeTreasuries } from "@/lib/fee-treasuries";

const T = "DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5";
const OTHER = "Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o";

describe("fee treasuries baked into the browser bundle", () => {
  it("parses the build variable (treasury plus optional allowlist), ignoring blanks and junk", () => {
    expect(bakedFeeTreasuries(`${T},`)).toEqual([T]);
    expect(bakedFeeTreasuries(` ${T} , ${OTHER} ,not-an-address`)).toEqual([T, OTHER]);
    expect(bakedFeeTreasuries(",")).toEqual([]);
    expect(bakedFeeTreasuries(undefined)).toEqual([]);
  });
  it("refuses a fee to any address that is not baked in", () => {
    expect(() => assertBakedTreasury(T, [T])).not.toThrow();
    expect(() => assertBakedTreasury(OTHER, [T])).toThrow(/does not know/);
  });
  it("does not check when nothing is baked in (local development)", () => {
    expect(() => assertBakedTreasury(OTHER, [])).not.toThrow();
  });
});

describe("fee of a new token, checked in the browser (BUG-086)", () => {
  it("pays the agreed amount to a known treasury", () => {
    expect(agreedFee({ lamports: "100", treasury: T }, 100n, [T])).toEqual({ lamports: 100n, treasury: T });
    expect(agreedFee({ lamports: "90", treasury: T }, 100n, [T])).toEqual({ lamports: 90n, treasury: T });
  });
  it("pays nothing when there is no fee", () => {
    expect(agreedFee({ lamports: "0", treasury: null }, 0n, [T])).toBeNull();
    expect(agreedFee({ lamports: "0", treasury: OTHER }, 100n, [T])).toBeNull();
  });
  it("refuses more than the person agreed to, and any other address", () => {
    expect(() => agreedFee({ lamports: "101", treasury: T }, 100n, [T])).toThrow(/higher than the amount shown/);
    expect(() => agreedFee({ lamports: "1", treasury: T }, 0n, [T])).toThrow(/higher than the amount shown/);
    expect(() => agreedFee({ lamports: "100", treasury: OTHER }, 100n, [T])).toThrow(/does not know/);
  });
});
