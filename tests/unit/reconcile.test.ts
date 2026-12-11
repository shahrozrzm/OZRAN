import { describe, expect, it } from "vitest";
import { reconcileReceipt, summarizeReconcile, type ReceiptRow } from "@/lib/finance/reconcile";
import type { SwapTx } from "@/lib/trade/record";

const PAYER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const TREASURY = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SYS = "11111111111111111111111111111111";
const row: ReceiptRow = { id: "r1", number: 1, signature: "sig", payerWallet: PAYER, treasury: TREASURY, lamports: 5000n, feeKey: "trading_bps" };

function tx(lamports: number, opts: { err?: unknown; payer?: string; dest?: string } = {}): SwapTx {
  return {
    meta: { err: opts.err ?? null, fee: 5000, preBalances: [], postBalances: [] },
    transaction: { message: { accountKeys: [{ pubkey: opts.payer ?? PAYER, signer: true }], instructions: [
      { programId: SYS, parsed: { type: "transfer", info: { source: opts.payer ?? PAYER, destination: opts.dest ?? TREASURY, lamports } } },
    ] } },
  } as SwapTx;
}

describe("fee reconciliation", () => {
  it("matches an exact on-chain transfer", () => {
    expect(reconcileReceipt(row, tx(5000)).status).toBe("match");
  });
  it("flags amount, destination, payer, failure and missing cases", () => {
    expect(reconcileReceipt(row, tx(4000))).toMatchObject({ status: "mismatch", onChain: "4000" });
    expect(reconcileReceipt(row, tx(5000, { dest: PAYER })).status).toBe("mismatch");
    expect(reconcileReceipt(row, tx(5000, { payer: TREASURY })).status).toBe("payer_mismatch");
    expect(reconcileReceipt(row, tx(5000, { err: { InstructionError: [0, "x"] } })).status).toBe("failed");
    expect(reconcileReceipt(row, null).status).toBe("missing");
  });
  it("summarizes", () => {
    const s = summarizeReconcile([reconcileReceipt(row, tx(5000)), reconcileReceipt(row, null)]);
    expect(s).toMatchObject({ total: 2, ok: false, counts: { match: 1, missing: 1 } });
  });
});
