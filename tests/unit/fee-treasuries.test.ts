import { describe, expect, it } from "vitest";
import { assertBakedTreasury, bakedFeeTreasuries } from "@/lib/fee-treasuries";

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
