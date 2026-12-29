import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { findSecrets } from "../../scripts/scan-secrets";

const unreverse = (s: string) => s.split(" ").map((w) => [...w].reverse().join("")).join(" ");

describe("repository secret scan", () => {
  // Fixtures are assembled at runtime so this file does not trip the scan it tests.
  it("flags real keypairs, PEM keys and unknown seed phrases", () => {
    const kp = Keypair.generate();
    expect(findSecrets(`[${Array.from(kp.secretKey).join(", ")}]`)).toContain("keypair array");
    expect(findSecrets(`KEY=${bs58.encode(kp.secretKey)}`)).toContain("base58 secret key");
    expect(findSecrets(["-----BEGIN", "PRIVATE KEY-----\nabc"].join(" "))).toContain("PEM private key");
    expect(findSecrets(unreverse("ooz tsirw nocab lacsif tibro yart eltneg yrettop emalf egru ranul otiuqsom")).length).toBe(1);
  });
  it("ignores signatures, code-like repeats and the public test vectors", () => {
    expect(findSecrets("5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW")).toEqual([]);
    expect(findSecrets("case return case return case return case return case return case return")).toEqual([]);
    expect(findSecrets("legal winner thank year wave sausage worth useful legal winner thank yellow")).toEqual([]);
  });
});
