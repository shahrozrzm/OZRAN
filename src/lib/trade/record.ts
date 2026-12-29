import "server-only";
import { NATIVE_MINT } from "@/lib/solana/constants";

type Bal = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } };
type ParsedIx = { programId: string; program?: string; parsed?: { type?: string; info?: { source?: string; destination?: string; lamports?: number } } };
export type SwapTx = {
  blockTime?: number | null;
  meta: { err: unknown; fee: number; preBalances: number[]; postBalances: number[]; preTokenBalances?: Bal[]; postTokenBalances?: Bal[]; innerInstructions?: { instructions: ParsedIx[] }[] | null } | null;
  transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[]; instructions: ParsedIx[] } };
};

export const JUPITER_PROGRAMS = new Set(["JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4"]);

/**
 * Derive what a wallet actually spent and received in a swap from on-chain balance changes.
 * Native SOL is reported as the wrapped-SOL mint; the fee is excluded from the SOL delta.
 * Pure — unit-tested.
 */
export function swapDeltas(tx: SwapTx, wallet: string) {
  const meta = tx.meta;
  if (!meta) return null;
  const deltas = new Map<string, bigint>();
  const add = (mint: string, v: bigint) => deltas.set(mint, (deltas.get(mint) ?? 0n) + v);
  for (const b of meta.postTokenBalances ?? []) if (b.owner === wallet) add(b.mint, BigInt(b.uiTokenAmount.amount));
  for (const b of meta.preTokenBalances ?? []) if (b.owner === wallet) add(b.mint, -BigInt(b.uiTokenAmount.amount));
  const idx = tx.transaction.message.accountKeys.findIndex((k) => k.pubkey === wallet);
  if (idx >= 0) {
    const feePaid = idx === 0 ? BigInt(meta.fee) : 0n;
    const sol = BigInt(meta.postBalances[idx] - meta.preBalances[idx]) + feePaid;
    if (sol !== 0n) add(NATIVE_MINT, sol);
  }
  const entries = [...deltas.entries()].filter(([, v]) => v !== 0n);
  // Amounts of different mints are not comparable, so prefer SPL tokens over SOL: a SOL change next to a
  // token change is usually account rent or a refund, not the traded leg.
  const pick = (sign: 1n | -1n) => {
    const c = entries.filter(([, v]) => (sign > 0n ? v > 0n : v < 0n));
    return c.find(([m]) => m !== NATIVE_MINT) ?? c[0];
  };
  const spent = pick(-1n);
  const got = pick(1n);
  if (!spent || !got) return null;
  return { inputMint: spent[0], inAmount: -spent[1], outputMint: got[0], outAmount: got[1] };
}

const SYSTEM_PROGRAM = "11111111111111111111111111111111";

/** Lamports `payer` sent to `treasury` in top-level System transfers of this transaction (the OZRAN swap fee). Pure. */
export function feeTransferLamports(tx: SwapTx, payer: string, treasury: string) {
  let total = 0n;
  for (const ix of tx.transaction.message.instructions) {
    const info = ix.parsed?.info;
    if (ix.programId === SYSTEM_PROGRAM && ix.parsed?.type === "transfer" && info?.source === payer && info.destination === treasury && typeof info.lamports === "number") total += BigInt(info.lamports);
  }
  return total;
}

/**
 * SOL that came back from one of the `from` wallets (OZRAN's fee wallets) to the wallet that paid. Counts direct transfers and
 * those a program makes, because a multisig pays through its program. Null when there is none, or the transaction failed. Pure.
 */
export function refundTransfer(tx: SwapTx, from: readonly string[], to: string): { fromWallet: string; lamports: bigint } | null {
  if (!tx.meta || tx.meta.err) return null;
  let fromWallet: string | null = null;
  let lamports = 0n;
  for (const ix of [...tx.transaction.message.instructions, ...(tx.meta.innerInstructions ?? []).flatMap((i) => i.instructions)]) {
    const info = ix.parsed?.info;
    if (ix.programId !== SYSTEM_PROGRAM || ix.parsed?.type !== "transfer" || info?.destination !== to || typeof info.lamports !== "number") continue;
    if (!info.source || !from.includes(info.source) || (fromWallet && fromWallet !== info.source)) continue;
    fromWallet = info.source;
    lamports += BigInt(info.lamports);
  }
  return fromWallet && lamports > 0n ? { fromWallet, lamports } : null;
}
