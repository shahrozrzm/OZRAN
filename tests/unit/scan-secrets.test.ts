import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { findSecrets } from "../../scripts/scan-secrets";

describe("repository secret scan", () => {
  it("flags real keypairs, PEM keys and unknown seed phrases", () => {
    const kp = Keypair.generate();
    expect(findSecrets(`[${Array.from(kp.secretKey).join(", ")}]`)).toContain("keypair array");
    expect(findSecrets(`KEY=${bs58.encode(kp.secretKey)}`)).toContain("base58 secret key");
    expect(findSecrets("-----BEGIN PRIVATE KEY-----\nabc")).toContain("PEM private key");
    expect(findSecrets("zoo wrist bacon fiscal orbit tray gentle pottery flame urge lunar mosquito").length).toBe(1);
  });
  it("ignores signatures, code-like repeats and the public test vectors", () => {
    expect(findSecrets("5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW")).toEqual([]);
    expect(findSecrets("case return case return case return case return case return case return")).toEqual([]);
    expect(findSecrets("legal winner thank year wave sausage worth useful legal winner thank yellow")).toEqual([]);
  });
});
