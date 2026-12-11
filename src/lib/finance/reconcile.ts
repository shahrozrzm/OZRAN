import { feeTransferLamports, type SwapTx } from "@/lib/trade/record";

export type ReceiptRow = { id: string; number: number; signature: string; payerWallet: string; treasury: string; lamports: bigint; feeKey: string };

export type ReconcileStatus = "match" | "mismatch" | "missing" | "failed" | "payer_mismatch";
export type ReconcileResult = { id: string; number: number; signature: string; feeKey: string; status: ReconcileStatus; recorded: string; onChain: string | null };

/**
 * Compares one recorded fee receipt with the transaction the chain returns for its signature.
 * Pure: no I/O, so it can be unit-tested with fixture transactions.
 *  - missing        the RPC node returned no transaction (pruned or never landed)
 *  - failed         the transaction failed on-chain, so no fee was actually received
 *  - payer_mismatch the fee payer (first account key) is not the recorded payer wallet
 *  - mismatch       the lamports transferred payer → treasury differ from the recorded amount
 */
export function reconcileReceipt(r: ReceiptRow, tx: SwapTx | null): ReconcileResult {
  const base = { id: r.id, number: r.number, signature: r.signature, feeKey: r.feeKey, recorded: r.lamports.toString() };
  if (!tx) return { ...base, status: "missing", onChain: null };
  if (tx.meta?.err) return { ...base, status: "failed", onChain: "0" };
  if (tx.transaction.message.accountKeys[0]?.pubkey !== r.payerWallet) return { ...base, status: "payer_mismatch", onChain: null };
  const paid = feeTransferLamports(tx, r.payerWallet, r.treasury);
  return { ...base, status: paid === r.lamports ? "match" : "mismatch", onChain: paid.toString() };
}

export function summarizeReconcile(results: ReconcileResult[]) {
  const counts: Record<ReconcileStatus, number> = { match: 0, mismatch: 0, missing: 0, failed: 0, payer_mismatch: 0 };
  for (const r of results) counts[r.status]++;
  return { total: results.length, counts, ok: results.every((r) => r.status === "match") };
}
