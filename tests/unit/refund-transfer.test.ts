import { describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
vi.mock("server-only", () => ({}));
import { refundTransfer, type SwapTx } from "@/lib/trade/record";

const SYSTEM = "11111111111111111111111111111111";
const k = () => Keypair.generate().publicKey.toBase58();
const feeWallet = k(), customer = k(), other = k();
const transfer = (source: string, destination: string, lamports: number, programId = SYSTEM) => ({ programId, parsed: { type: "transfer", info: { source, destination, lamports } } });
const tx = (o: { top?: unknown[]; inner?: unknown[]; err?: unknown }) => ({
  meta: { err: o.err ?? null, fee: 5_000, preBalances: [], postBalances: [], innerInstructions: o.inner ? [{ index: 0, instructions: o.inner }] : [] },
  transaction: { message: { accountKeys: [], instructions: o.top ?? [] } },
}) as unknown as SwapTx;

describe("the SOL a transaction pays back to a customer (CR-12)", () => {
  it("reads a direct transfer, and adds up several", () => {
    expect(refundTransfer(tx({ top: [transfer(feeWallet, customer, 50_000_000)] }), [feeWallet], customer)).toEqual({ fromWallet: feeWallet, lamports: 50_000_000n });
    expect(refundTransfer(tx({ top: [transfer(feeWallet, customer, 1), transfer(feeWallet, customer, 2)] }), [feeWallet], customer)?.lamports).toBe(3n);
  });
  it("reads a transfer that a multisig's program makes", () => {
    const paid = tx({ top: [{ programId: "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf", data: "x" }], inner: [transfer(feeWallet, customer, 7)] });
    expect(refundTransfer(paid, [other, feeWallet], customer)).toEqual({ fromWallet: feeWallet, lamports: 7n });
  });
  it("counts nothing else: another sender, another recipient, tokens, a failed transaction", () => {
    expect(refundTransfer(tx({ top: [transfer(other, customer, 5)] }), [feeWallet], customer)).toBeNull();
    expect(refundTransfer(tx({ top: [transfer(feeWallet, other, 5)] }), [feeWallet], customer)).toBeNull();
    expect(refundTransfer(tx({ top: [transfer(feeWallet, customer, 5, "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")] }), [feeWallet], customer)).toBeNull();
    expect(refundTransfer(tx({ top: [transfer(feeWallet, customer, 5)], err: { InstructionError: [0, "Custom"] } }), [feeWallet], customer)).toBeNull();
    expect(refundTransfer(tx({}), [feeWallet], customer)).toBeNull();
  });
});
