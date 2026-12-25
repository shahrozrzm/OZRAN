import { feeTransferLamports, type SwapTx } from "@/lib/trade/record";
import { solChange } from "@/lib/treasury";
import { receiptNo, type NumberedReceipt } from "./receipt-no";

export type ReceiptRow = NumberedReceipt & { id: string; signature: string; payerWallet: string; treasury: string; lamports: bigint; feeKey: string };

export type ReconcileStatus = "match" | "mismatch" | "missing" | "failed" | "payer_mismatch" | "unverified";
export type ReconcileResult = { id: string; receipt: string; signature: string; feeKey: string; status: ReconcileStatus; recorded: string; onChain: string | null; error?: string };
/** Statuses that mean the chain contradicts the ledger. "unverified" (the RPC call itself failed) is not one of them. */
const DISCREPANCIES: readonly ReconcileStatus[] = ["mismatch", "missing", "failed", "payer_mismatch"];

/**
 * Compares one recorded fee receipt with the transaction the chain returns for its signature.
 * Pure: no I/O, so it can be unit-tested with fixture transactions.
 *  - missing        the RPC node returned no transaction (pruned or never landed)
 *  - failed         the transaction failed on-chain, so no fee was actually received
 *  - payer_mismatch the fee payer (first account key) is not the recorded payer wallet; for a trade on a launch curve,
 *                   the recorded trader did not sign it
 *  - mismatch       the lamports transferred payer → treasury differ from the recorded amount; for a trade on a launch
 *                   curve, where the program pays the fee, what the fee wallet received does
 * A receipt whose transaction could not be read at all (RPC error, timeout, rate limit) is "unverified", see
 * unverifiedReceipt: that says nothing about the receipt and must not be reported as missing.
 */
export function reconcileReceipt(r: ReceiptRow, tx: SwapTx | null): ReconcileResult {
  const base = { id: r.id, receipt: receiptNo(r), signature: r.signature, feeKey: r.feeKey, recorded: r.lamports.toString() };
  if (!tx) return { ...base, status: "missing", onChain: null };
  if (tx.meta?.err) return { ...base, status: "failed", onChain: "0" };
  const curve = r.feeKey === "curve_trade_bps";
  const keys = tx.transaction.message.accountKeys;
  if (curve ? !keys.some((k) => k.signer && k.pubkey === r.payerWallet) : keys[0]?.pubkey !== r.payerWallet) return { ...base, status: "payer_mismatch", onChain: null };
  const paid = curve ? BigInt(solChange(tx, r.treasury) ?? 0) : feeTransferLamports(tx, r.payerWallet, r.treasury);
  return { ...base, status: paid === r.lamports ? "match" : "mismatch", onChain: paid.toString() };
}

/** The RPC call for this receipt failed, so it was not checked. */
export function unverifiedReceipt(r: ReceiptRow, error: string): ReconcileResult {
  return { id: r.id, receipt: receiptNo(r), signature: r.signature, feeKey: r.feeKey, recorded: r.lamports.toString(), status: "unverified", onChain: null, error: error.slice(0, 200) };
}

/** ok: every receipt checked and matching. discrepancy: at least one receipt the chain contradicts. */
export function summarizeReconcile(results: ReconcileResult[]) {
  const counts: Record<ReconcileStatus, number> = { match: 0, mismatch: 0, missing: 0, failed: 0, payer_mismatch: 0, unverified: 0 };
  for (const r of results) counts[r.status]++;
  return { total: results.length, counts, ok: results.every((r) => r.status === "match"), discrepancy: results.some((r) => DISCREPANCIES.includes(r.status)) };
}
