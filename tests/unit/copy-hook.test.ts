import { describe, expect, it } from "vitest";
import { hookAddresses } from "@/lib/copy-trade/hook";

const A = "DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5";
const B = "Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o";
const C = "ddH2v1x2Fbn5cWbnkBsjza225Zd8GCR5idSwQHGpmSK";

describe("Helius webhook payload", () => {
  it("reads the enhanced format", () => {
    const got = hookAddresses([{ feePayer: A, accountData: [{ account: B }], tokenTransfers: [{ fromUserAccount: C, toUserAccount: A }], description: "ignored" }]);
    expect(got.sort()).toEqual([A, B, C].sort());
  });
  it("reads the raw format (string keys and {pubkey} keys)", () => {
    expect(hookAddresses([{ transaction: { message: { accountKeys: [A, { pubkey: B }] } } }]).sort()).toEqual([A, B].sort());
  });
  it("ignores anything that is not a base58 address, and non-array bodies", () => {
    expect(hookAddresses([{ feePayer: "not an address", accountData: [{ account: "0OIl" + "x".repeat(40) }, { account: 42 }] }])).toEqual([]);
    expect(hookAddresses({ feePayer: A })).toEqual([]);
    expect(hookAddresses(null)).toEqual([]);
  });
  it("caps how much of a payload it reads", () => {
    const many = Array.from({ length: 500 }, () => ({ feePayer: A }));
    expect(hookAddresses(many)).toEqual([A]);
    const wide = [{ accountData: Array.from({ length: 1000 }, (_, i) => ({ account: i < 64 ? A : B })) }];
    expect(hookAddresses(wide)).toEqual([A]); // only the first 64 keys of a transaction are read
  });
});
