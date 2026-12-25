import { describe, expect, it } from "vitest";
import { reconcileReceipt, summarizeReconcile, unverifiedReceipt, type ReceiptRow } from "@/lib/finance/reconcile";
import type { SwapTx } from "@/lib/trade/record";

const PAYER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const TREASURY = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SYS = "11111111111111111111111111111111";
const row: ReceiptRow = { id: "r1", network: "mainnet", number: 40, mainnetNumber: 1, signature: "sig", payerWallet: PAYER, treasury: TREASURY, lamports: 5000n, feeKey: "trading_bps" };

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
    expect(reconcileReceipt(row, tx(5000))).toMatchObject({ status: "match", receipt: "OZR-000001" });
  });
  it("flags amount, destination, payer, failure and missing cases", () => {
    expect(reconcileReceipt(row, tx(4000))).toMatchObject({ status: "mismatch", onChain: "4000" });
    expect(reconcileReceipt(row, tx(5000, { dest: PAYER })).status).toBe("mismatch");
    expect(reconcileReceipt(row, tx(5000, { payer: TREASURY })).status).toBe("payer_mismatch");
    expect(reconcileReceipt(row, tx(5000, { err: { InstructionError: [0, "x"] } })).status).toBe("failed");
    expect(reconcileReceipt(row, null).status).toBe("missing");
  });
  it("a fee paid by the launch program is what the fee wallet received, and the trader must have signed (CR-18)", () => {
    const trade = (got: number, signer = PAYER): SwapTx => ({
      meta: { err: null, fee: 5000, preBalances: [9, 100, 0], postBalances: [1, 100 + got, 7] },
      transaction: { message: { accountKeys: [{ pubkey: signer, signer: true }, { pubkey: TREASURY, signer: false }, { pubkey: SYS, signer: false }], instructions: [{ programId: "Launch" }] } },
    });
    const curve = { ...row, feeKey: "curve_trade_bps" };
    expect(reconcileReceipt(curve, trade(5000))).toMatchObject({ status: "match", onChain: "5000" });
    expect(reconcileReceipt(curve, trade(0))).toMatchObject({ status: "mismatch", onChain: "0" });
    expect(reconcileReceipt(curve, trade(5000, TREASURY)).status).toBe("payer_mismatch");
  });
  it("summarizes", () => {
    const s = summarizeReconcile([reconcileReceipt(row, tx(5000)), reconcileReceipt(row, null)]);
    expect(s).toMatchObject({ total: 2, ok: false, counts: { match: 1, missing: 1 } });
  });
});

describe("fee reconciliation: RPC failures are not discrepancies (BUG-011)", () => {
  it("an unread receipt is unverified, not missing", () => {
    expect(unverifiedReceipt(row, "429 Too Many Requests")).toMatchObject({ status: "unverified", onChain: null, error: "429 Too Many Requests" });
  });
  it("unverified receipts make the run not ok but raise no discrepancy", () => {
    const s = summarizeReconcile([reconcileReceipt(row, tx(5000)), unverifiedReceipt(row, "timeout")]);
    expect(s).toMatchObject({ total: 2, ok: false, discrepancy: false, counts: { match: 1, unverified: 1, missing: 0 } });
  });
  it("a real discrepancy is still one when other receipts are unverified", () => {
    const s = summarizeReconcile([unverifiedReceipt(row, "timeout"), reconcileReceipt(row, null), reconcileReceipt(row, tx(4000))]);
    expect(s).toMatchObject({ ok: false, discrepancy: true, counts: { unverified: 1, missing: 1, mismatch: 1 } });
  });
});
