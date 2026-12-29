import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { looksLikeSecret } from "@/lib/support/secrets";

describe("looksLikeSecret", () => {
  it("catches seed phrases, base58 secret keys and keypair arrays", () => {
    expect(looksLikeSecret("my words: abandon ability able about above absent absorb abstract absurd abuse access accident please help")).toBe(true);
    expect(looksLikeSecret("Legal winner thank year wave sausage worth useful legal winner thank yellow")).toBe(true);
    const kp = Keypair.generate();
    expect(looksLikeSecret(`key ${bs58.encode(kp.secretKey)}`)).toBe(true);
    expect(looksLikeSecret(`[${Array.from(kp.secretKey).join(",")}]`)).toBe(true);
    expect(looksLikeSecret(`[${Array.from({ length: 64 }, (_, i) => i).join(",")}]`)).toBe(false);
  });
  it("lets ordinary messages, addresses and signatures through", () => {
    expect(looksLikeSecret("My swap failed yesterday and I can not see the tokens in my wallet, can you check the transaction please?")).toBe(false);
    expect(looksLikeSecret("wallet 9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3")).toBe(false);
    expect(looksLikeSecret("tx 5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW")).toBe(false);
  });
});
