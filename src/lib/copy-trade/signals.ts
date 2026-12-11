/**
 * Copy-trading signals: a followed wallet's recent SOL ⇄ token swaps, read from the chain.
 * Signals are information only. OZRAN never trades for the user: each copy is a new transaction the
 * user reviews and signs in their own wallet.
 */
import type { NetworkId } from "@/lib/env";
import { rpc } from "@/lib/server/rpc";
import { swapSignalFromTx, type CopySignal, type RawSwapTx } from "./parse";
export { suggestedBuyLamports, type CopySignal } from "./parse";

/** The leader's most recent swaps (newest first). */
export async function leaderSignals(network: NetworkId, leader: string, limit = 15): Promise<CopySignal[]> {
  const sigs = await rpc<{ signature: string; err: unknown }[]>(network, "getSignaturesForAddress", [leader, { limit, commitment: "confirmed" }]);
  const out: CopySignal[] = [];
  const queue = sigs.filter((s) => !s.err);
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const tx = await rpc<RawSwapTx | null>(network, "getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]).catch(() => null);
      const sig = tx ? swapSignalFromTx(s.signature, tx, leader) : null;
      if (sig) out.push(sig);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return out.sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0));
}

