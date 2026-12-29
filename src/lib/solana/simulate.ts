import { ComputeBudgetProgram, VersionedTransaction, type Connection, type PublicKey, type Transaction, type TransactionInstruction } from "@solana/web3.js";
import type { NetworkId } from "@/lib/env";
import { PRIORITY_MICRO_LAMPORTS, PRIORITY_UNITS } from "./constants";

/**
 * Trial run of a transaction nobody has signed yet. The node uses a blockhash of its own: Mainnet's address is served by
 * many nodes, and one that is a moment behind does not know the blockhash another one just gave out. It then answered
 * "BlockhashNotFound" for a transaction with nothing wrong, and the wallet never opened (BUG-144).
 */
export function simulateUnsigned(connection: Connection, tx: Transaction, watch?: PublicKey[]) {
  return connection.simulateTransaction(new VersionedTransaction(tx.compileMessage()), {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
    ...(watch ? { accounts: { encoding: "base64" as const, addresses: watch.map((k) => k.toBase58()) } } : {}),
  });
}

/**
 * On Mainnet: a price per compute unit, so the transaction does not wait behind everyone who pays one (BUG-121, BUG-146).
 * A limit or price that is already there stays. Elsewhere the instructions are returned as they are.
 */
export function withPriority(ixs: TransactionInstruction[], network: NetworkId): TransactionInstruction[] {
  if (network !== "mainnet") return ixs;
  const has = (kind: number) => ixs.some((ix) => ix.programId.equals(ComputeBudgetProgram.programId) && ix.data[0] === kind);
  return [
    ...(has(2) ? [] : [ComputeBudgetProgram.setComputeUnitLimit({ units: PRIORITY_UNITS })]),
    ...(has(3) ? [] : [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICRO_LAMPORTS })]),
    ...ixs,
  ];
}
