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

/** Outside calls one request may spend here; the platform allows 50 in all (BUG-056). */
export const SIGNAL_CALLS = 40;
/** A confirmed transaction never changes: what was read once costs no call again. */
const read = new Map<string, CopySignal | null>();
/** Tests: forget what was read. */
export const __clearSignals = () => read.clear();

/**
 * Recent swaps of several leaders within the calls of one request: newest transactions first. What does not fit is
 * read at the next refresh (`partial`), so a list is never silently short.
 */
export async function followedSignals(network: NetworkId, leaders: string[], limit = 15): Promise<{ signals: Map<string, CopySignal[]>; partial: boolean }> {
  const uniq = [...new Set(leaders)];
  let partial = false;
  let lastError: unknown = null;
  const lists = await Promise.all(uniq.map(async (leader) => {
    try {
      const sigs = await rpc<{ signature: string; err: unknown; blockTime?: number | null }[]>(network, "getSignaturesForAddress", [leader, { limit, commitment: "confirmed" }]);
      return sigs.filter((s) => !s.err).map((s) => ({ leader, signature: s.signature, at: s.blockTime ?? 0, key: `${network}:${leader}:${s.signature}` }));
    } catch (e) { partial = true; lastError = e; return null; }
  }));
  // Nothing could be read at all: that is an error, not "no recent trades".
  if (lastError && lists.every((l) => !l)) throw lastError;
  const all = lists.flatMap((l) => l ?? []).sort((a, b) => b.at - a.at);
  const missing = all.filter((x) => !read.has(x.key));
  const queue = missing.slice(0, Math.max(0, SIGNAL_CALLS - uniq.length));
  if (queue.length < missing.length) partial = true;
  const worker = async () => {
    for (let x = queue.shift(); x; x = queue.shift()) {
      const tx = await rpc<RawSwapTx | null>(network, "getTransaction", [x.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]).catch(() => null);
      if (tx) read.set(x.key, swapSignalFromTx(x.signature, tx, x.leader));
      else partial = true;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  const signals = new Map<string, CopySignal[]>(uniq.map((l) => [l, []]));
  for (const x of all) { const s = read.get(x.key); if (s) signals.get(x.leader)!.push(s); }
  for (const k of read.keys()) { if (read.size <= 3000) break; read.delete(k); }
  return { signals, partial };
}
