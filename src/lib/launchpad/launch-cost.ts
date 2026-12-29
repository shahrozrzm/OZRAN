/**
 * Pre-signing cost estimate for a transaction, from the RPC rather than hard-coded numbers:
 * - network fee: `getFeeForMessage` for the exact message;
 * - rent: the lamports the simulation leaves in each account the transaction creates or funds, minus what those
 *   accounts held before.
 * The simulation also proves the transaction would succeed right now. It is an estimate: the blockhash, fees and
 * on-chain state can change before the wallet sends it, and priority fees added by a wallet are not included.
 */
import { simulateUnsigned } from "@/lib/solana/simulate";
import { Transaction, type Connection, type PublicKey, type TransactionInstruction } from "@solana/web3.js";

export type CostEstimate =
  | { ok: true; feeLamports: number | null; rentLamports: number; totalLamports: number; units: number | null }
  | { ok: false; reason: "simulation"; detail: string; logs: string[] };

export async function estimateCost(connection: Connection, payer: PublicKey, ixs: TransactionInstruction[], funded: PublicKey[]): Promise<CostEstimate> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: payer, blockhash, lastValidBlockHeight }).add(...ixs);
  const [before, sim, fee] = await Promise.all([
    connection.getMultipleAccountsInfo(funded, "confirmed"),
    simulateUnsigned(connection, tx, funded),
    connection.getFeeForMessage(tx.compileMessage(), "confirmed").catch(() => ({ value: null })),
  ]);
  if (sim.value.err) return { ok: false, reason: "simulation", detail: JSON.stringify(sim.value.err), logs: (sim.value.logs ?? []).slice(-6) };
  const after = sim.value.accounts ?? [];
  let rent = 0;
  funded.forEach((_, i) => { rent += Math.max(0, (after[i]?.lamports ?? 0) - (before[i]?.lamports ?? 0)); });
  const feeLamports = fee.value ?? null;
  return { ok: true, feeLamports, rentLamports: rent, totalLamports: rent + (feeLamports ?? 0), units: sim.value.unitsConsumed ?? null };
}
