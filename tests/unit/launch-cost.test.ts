import { describe, expect, it, vi } from "vitest";
import { Keypair, SystemProgram, type Connection } from "@solana/web3.js";
import { estimateCost } from "@/lib/launchpad/launch-cost";

const payer = Keypair.generate().publicKey;
const a = Keypair.generate().publicKey, b = Keypair.generate().publicKey;
const ix = SystemProgram.transfer({ fromPubkey: payer, toPubkey: a, lamports: 1 });

function conn(over: Partial<Record<keyof Connection, unknown>>) {
  return {
    getLatestBlockhash: vi.fn().mockResolvedValue({ blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 10 }),
    getMultipleAccountsInfo: vi.fn().mockResolvedValue([null, { lamports: 890_880 }]),
    simulateTransaction: vi.fn().mockResolvedValue({ value: { err: null, logs: [], accounts: [{ lamports: 2_500_000 }, { lamports: 890_880 }], unitsConsumed: 42_000 } }),
    getFeeForMessage: vi.fn().mockResolvedValue({ value: 5000 }),
    ...over,
  } as unknown as Connection;
}

describe("estimateCost", () => {
  it("adds rent left in new accounts to the RPC's fee for the exact message", async () => {
    const r = await estimateCost(conn({}), payer, [ix], [a, b]);
    expect(r).toEqual({ ok: true, feeLamports: 5000, rentLamports: 2_500_000, totalLamports: 2_505_000, units: 42_000 });
  });

  it("does not count lamports an account already held", async () => {
    const r = await estimateCost(conn({ getMultipleAccountsInfo: vi.fn().mockResolvedValue([{ lamports: 2_000_000 }, { lamports: 890_880 }]) }), payer, [ix], [a, b]);
    expect(r.ok && r.rentLamports).toBe(500_000);
  });

  it("reports a failing simulation instead of a cost", async () => {
    const r = await estimateCost(conn({ simulateTransaction: vi.fn().mockResolvedValue({ value: { err: { InstructionError: [0, { Custom: 6007 }] }, logs: ["a", "b"] } }) }), payer, [ix], [a]);
    expect(r).toMatchObject({ ok: false, reason: "simulation", logs: ["a", "b"] });
  });

  it("keeps the fee unknown when the RPC cannot price the message", async () => {
    const r = await estimateCost(conn({ getFeeForMessage: vi.fn().mockRejectedValue(new Error("x")) }), payer, [ix], [a, b]);
    expect(r).toMatchObject({ ok: true, feeLamports: null, totalLamports: 2_500_000 });
  });
});
