import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { NATIVE_MINT } from "@solana/spl-token";
import { cpmmAuthority, quoteExactIn, sortMints, type PoolState } from "@/lib/solana/cpmm";

const state = (reserveSol: bigint, reserveToken: bigint, creator = false): PoolState => ({
  pool: { enableCreatorFee: creator } as PoolState["pool"],
  config: { tradeFeeRate: 2500n, creatorFeeRate: 2500n } as PoolState["config"],
  reserve0: reserveSol,
  reserve1: reserveToken,
  reserveSol,
  reserveToken,
  solIs0: true,
});

describe("Raydium CPMM (devnet)", () => {
  it("derives Raydium's published devnet authority", () => {
    expect(cpmmAuthority().toBase58()).toBe("CXniRufdq5xL8t8jZAPxsPZDpuudwuJSPWnbcD5Y5Nxq");
  });

  it("sorts mints byte-wise as the program requires", () => {
    const other = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
    const [a, b] = sortMints(other, NATIVE_MINT);
    expect(Buffer.compare(a.toBuffer(), b.toBuffer())).toBeLessThan(0);
    expect(sortMints(NATIVE_MINT, other)).toEqual([a, b]);
  });

  it("quotes constant-product output after the 0.25% trade fee", () => {
    // Matches a simulated devnet swap: 0.1 SOL into pool 12UGE4… returned exactly this amount.
    const q = quoteExactIn(state(90_371_434_451n, 200_562_283_530_890n), "buy", 100_000_000n, 100)!;
    expect(q.fee).toBe(250_000n);
    expect(q.out).toBe((200_562_283_530_890n * 99_750_000n) / (90_371_434_451n + 99_750_000n));
    expect(q.minOut).toBe((q.out * 9_900n) / 10_000n);
  });

  it("never overstates output when a creator fee applies", () => {
    const plain = quoteExactIn(state(10n ** 10n, 10n ** 12n), "sell", 10n ** 9n, 50)!;
    const withCreator = quoteExactIn(state(10n ** 10n, 10n ** 12n, true), "sell", 10n ** 9n, 50)!;
    expect(withCreator.out).toBeLessThan(plain.out);
  });

  it("returns null for empty pools or zero input", () => {
    expect(quoteExactIn(state(0n, 10n), "buy", 1n, 50)).toBeNull();
    expect(quoteExactIn(state(10n, 10n), "buy", 0n, 50)).toBeNull();
  });
});
