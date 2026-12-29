import { describe, expect, it } from "vitest";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";
import { activityFromTx, buildPassport, canonical, concentration, fingerprint, ixName, type ActivityTx } from "@/lib/launchpad/passport";
import { IX, type SaleState } from "@/lib/launchpad/program";

const K = (n: number) => new PublicKey(Uint8Array.from({ length: 32 }, () => n));
const SOL = 1_000_000_000n;
function sale(over: Partial<SaleState> = {}): SaleState {
  return {
    address: K(1), creator: K(2), saleId: 1n, tokenMint: K(3), quoteMint: K(4), treasury: K(5),
    rateNum: 1000n, rateDen: 1n, softCap: 30n * SOL, hardCap: 100n * SOL, minContribution: SOL / 10n, maxPerWallet: 5n * SOL,
    startTs: 1000, endTs: 2000, tgeBps: 2500, cliffSeconds: 0, vestingSeconds: 30 * 86400,
    tokensDeposited: 100_000n * SOL, totalRaised: 0n, contributors: 0, finalized: false, finalizedTs: 0, cancelled: false, depositReclaimed: false,
    guardian: null, paused: false, totalEntitled: 0n, totalClaimed: 0n, totalRefunded: 0n, ...over,
  };
}
const goodMint = { mintAuthority: null, freezeAuthority: null, supply: 1_000_000n * SOL, decimals: 9 };
const state = (p: ReturnType<typeof buildPassport>, k: string) => p.checks.find((c) => c.key === k)?.state;

describe("launch integrity passport", () => {
  it("grades a well-formed sale A", () => {
    const p = buildPassport({ sale: sale(), mint: goodMint, vaultTokens: 100_000n * SOL, contributions: Array.from({ length: 20 }, () => SOL), now: 1500 });
    expect(p.grade).toBe("A");
    expect(p.score).toBe(100);
    expect(state(p, "concentration")).toBe("pass");
  });
  it("fails the deposit when the vault cannot cover a full sale, and caps the grade at D", () => {
    const p = buildPassport({ sale: sale(), mint: goodMint, vaultTokens: 99_999n * SOL, contributions: [], now: 1500 });
    expect(state(p, "deposit")).toBe("fail");
    expect(p.grade).toBe("D");
  });
  it("flags live authorities, a low soft cap, a big wallet cap, a pause and whale concentration", () => {
    const p = buildPassport({
      sale: sale({ softCap: 10n * SOL, maxPerWallet: 50n * SOL, paused: true, guardian: K(9) }),
      mint: { ...goodMint, mintAuthority: K(7).toBase58(), freezeAuthority: K(8).toBase58() },
      vaultTokens: 100_000n * SOL, contributions: [90n * SOL, SOL, SOL, SOL, SOL, SOL], now: 1500,
    });
    expect([state(p, "mintAuthority"), state(p, "freezeAuthority"), state(p, "softCap"), state(p, "walletCap"), state(p, "paused"), state(p, "guardian"), state(p, "concentration")])
      .toEqual(["warn", "warn", "warn", "fail", "warn", "info", "fail"]);
    expect(p.score).toBeLessThan(75);
  });
  it("does not expect tokens in a cancelled sale", () => {
    const p = buildPassport({ sale: sale({ cancelled: true }), mint: goodMint, vaultTokens: null, contributions: [], now: 1500 });
    expect(state(p, "deposit")).toBe("info");
  });
  it("measures concentration and buckets contributions", () => {
    const c = concentration([50n * SOL, 30n * SOL, 15n * SOL, 5n * SOL, SOL / 20n, 0n]);
    expect(c.count).toBe(5);
    expect(Math.round(c.top1Pct)).toBe(50);
    expect(c.top10Pct).toBe(100);
    expect(c.buckets).toEqual([1, 0, 1, 3, 0]);
    expect(concentration([SOL]).hhi).toBe(10000);
  });
  it("fingerprints canonically", async () => {
    expect(canonical({ b: 1n, a: [2, { d: null, c: "x" }] })).toBe('{"a":[2,{"c":"x","d":null}],"b":"1"}');
    expect(await fingerprint({ a: 1, b: 2 })).toBe(await fingerprint({ b: 2, a: 1 }));
    expect(await fingerprint({ a: 1 })).not.toBe(await fingerprint({ a: 2 }));
  });
  it("reads activity from a contribute transaction", () => {
    const programId = K(11).toBase58(), vault = K(12).toBase58(), payer = K(13).toBase58();
    const data = bs58.encode(Uint8Array.from([...IX.contribute, 1, 2, 3]));
    expect(ixName(data)).toBe("contribute");
    expect(ixName("1")).toBeNull();
    const tx: ActivityTx = {
      blockTime: 1700000000,
      meta: { err: null, preTokenBalances: [{ accountIndex: 1, mint: "x", uiTokenAmount: { amount: "1000" } }], postTokenBalances: [{ accountIndex: 1, mint: "x", uiTokenAmount: { amount: "2501000" } }] },
      transaction: { signatures: ["sig"], message: { accountKeys: [{ pubkey: payer, signer: true }, { pubkey: vault, signer: false }], instructions: [{ programId: "other", data: "x" }, { programId, data }] } },
    };
    expect(activityFromTx(tx, programId, vault)).toEqual({ signature: "sig", time: 1700000000, kind: "contribute", wallet: payer, lamports: "2500000", failed: false });
    expect(activityFromTx({ ...tx, transaction: { ...tx.transaction, message: { ...tx.transaction.message, instructions: [] } } }, programId, vault)).toBeNull();
  });
});
