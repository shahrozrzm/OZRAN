/**
 * Pure rules for the automated copy-trading executor (no I/O, unit-tested).
 * The Swig role on-chain is the hard limit; these rules are the server's own, stricter checks on top of it,
 * so a bad route or a bad signal is refused before anything is signed.
 */
import { ComputeBudgetProgram, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PROGRAMS } from "@/lib/solana/inspect-tx";
import { suggestedBuyLamports, type CopySignal } from "@/lib/copy-trade/parse";
import { WSOL_MINT } from "./automation";

/** Signals older than this are not copied. The executor runs every minute, so a signal gets about three chances. */
export const MAX_SIGNAL_AGE_SEC = 180;
/** How long an automation runs before the server stops it on its own (the user turns it on again to continue). */
export const AUTOMATION_DAYS = [1, 7, 30] as const;
export const DEFAULT_AUTOMATION_DAYS = 7;
export const expiryFrom = (nowMs: number, days: number) => new Date(nowMs + days * 86_400_000);
/** Smallest buy worth sending (network fees and rent would eat anything smaller). */
export const MIN_BUY_LAMPORTS = 5_000_000n; // 0.005 SOL
/** Room for rent (output token account, WSOL account) on top of the buy size when checking the simulated SOL change. */
export const RENT_ALLOWANCE_LAMPORTS = 5_000_000n;
/** Jupiter route size: keeps the Swig-wrapped transaction under the 1232-byte limit. */
export const MAX_ROUTE_ACCOUNTS = 28;

export type PlanSkip = "side" | "stale" | "beforeStart" | "tooSmall" | "cap" | "sameMint";
export type BuyPlan = { lamports: bigint } | { skip: PlanSkip };

/** How much SOL to spend copying one leader buy, or why not. */
export function planBuy(p: {
  signal: Pick<CopySignal, "side" | "blockTime" | "mint" | "solLamports">;
  follow: { sizing: string; fixedLamports: bigint; ratioBps: number; maxLamports: bigint };
  automation: { maxTradeLamports: bigint; dailyCapLamports: bigint; enabledAtSec: number };
  spentInWindowLamports: bigint;
  nowSec: number;
}): BuyPlan {
  const { signal: s } = p;
  if (s.side !== "buy") return { skip: "side" }; // the executor can only buy; sells stay with the user
  if (s.mint === WSOL_MINT) return { skip: "sameMint" };
  if (s.blockTime == null || s.blockTime < p.automation.enabledAtSec) return { skip: "beforeStart" };
  if (p.nowSec - s.blockTime > MAX_SIGNAL_AGE_SEC) return { skip: "stale" };
  let n = suggestedBuyLamports(p.follow, BigInt(s.solLamports));
  if (n > p.automation.maxTradeLamports) n = p.automation.maxTradeLamports;
  const left = p.automation.dailyCapLamports - p.spentInWindowLamports;
  if (left < MIN_BUY_LAMPORTS) return { skip: "cap" };
  if (n > left) n = left;
  if (n < MIN_BUY_LAMPORTS) return { skip: "tooSmall" };
  return { lamports: n };
}

/** SPL Token instruction tags, and the System program's Transfer tag. */
const CLOSE_ACCOUNT = 9;
const SYNC_NATIVE = 17;
const SYSTEM_TRANSFER = 2;

/**
 * Removes the steps Swig would refuse or that belong to the outer transaction: compute-budget instructions
 * (the executor sets its own) and the closing of the wallet's WSOL account (Swig refuses any close, tested; the
 * account is left open, empty, and reused by the next buy).
 */
export function stripForSwig(ixs: TransactionInstruction[], wallet: PublicKey): TransactionInstruction[] {
  const wsolAta = getAssociatedTokenAddressSync(new PublicKey(WSOL_MINT), wallet, true, TOKEN_PROGRAM_ID);
  return ixs.filter((ix) => {
    if (ix.programId.equals(ComputeBudgetProgram.programId)) return false;
    if (ix.programId.equals(TOKEN_PROGRAM_ID) && ix.data[0] === CLOSE_ACCOUNT && ix.keys[0]?.pubkey.equals(wsolAta)) return false;
    return true;
  });
}

/**
 * Checks a buy's instructions before the executor wraps them. Exactly one swap on the network's swap program, which
 * delivers into the wallet's own associated token account for the output mint (classic SPL Token only); every other
 * instruction is one of: create the wallet's own token account, move SOL from the wallet into its own WSOL account,
 * or sync that WSOL account. No signer other than the wallet. Anything else is refused.
 */
export function checkBuyInstructions(ixs: TransactionInstruction[], swap: TransactionInstruction, wallet: PublicKey, outputMint: PublicKey, swapProgram: string): string | null {
  if (!ixs.includes(swap)) return "swap instruction missing";
  if (swap.programId.toBase58() !== swapProgram) return "swap is not the network's swap program";
  if (ixs.filter((ix) => ix.programId.toBase58() === swapProgram).length !== 1) return "more than one swap instruction";
  const wsolAta = getAssociatedTokenAddressSync(new PublicKey(WSOL_MINT), wallet, true, TOKEN_PROGRAM_ID);
  for (const ix of ixs) {
    for (const k of ix.keys) if (k.isSigner && !k.pubkey.equals(wallet)) return `unexpected signer: ${k.pubkey.toBase58()}`;
    if (ix === swap) continue;
    const id = ix.programId.toBase58();
    if (id === PROGRAMS.ata) {
      // Create (or create-if-missing) an associated token account owned by the wallet, paid by the wallet.
      if (!(ix.data.length === 0 || (ix.data.length === 1 && (ix.data[0] === 0 || ix.data[0] === 1)))) return "unexpected associated-token instruction";
      if (!ix.keys[0]?.pubkey.equals(wallet) || !ix.keys[2]?.pubkey.equals(wallet)) return "token account for someone else";
    } else if (id === PROGRAMS.system) {
      // Only a SOL transfer from the wallet into its own WSOL account (wrapping the buy amount).
      if (ix.data.length !== 12 || ix.data.readUInt32LE(0) !== SYSTEM_TRANSFER) return "unexpected system instruction";
      if (!ix.keys[0]?.pubkey.equals(wallet) || !ix.keys[1]?.pubkey.equals(wsolAta)) return "SOL transfer outside the wallet";
    } else if (id === PROGRAMS.token) {
      if (!(ix.data.length === 1 && ix.data[0] === SYNC_NATIVE && ix.keys[0]?.pubkey.equals(wsolAta))) return "unexpected token instruction";
    } else {
      return `program not allowed: ${id}`;
    }
  }
  const outAta = getAssociatedTokenAddressSync(outputMint, wallet, true, TOKEN_PROGRAM_ID);
  if (!swap.keys.some((k) => k.pubkey.equals(outAta) && k.isWritable)) return "swap does not deliver to the wallet's own token account";
  return null;
}

/**
 * Checks the simulated result: the wallet received the output token, and it spent no more SOL than the buy plus rent.
 * (The executor pays the network fee from its own key, so fees are not in the wallet's change.)
 */
export function checkSimulatedBuy(p: { solBefore: bigint; solAfter: bigint; outBefore: bigint; outAfter: bigint; lamports: bigint; minOut: bigint }): string | null {
  if (p.outAfter - p.outBefore < p.minOut || p.outAfter <= p.outBefore) return "the wallet would not receive the token";
  if (p.solBefore - p.solAfter > p.lamports + RENT_ALLOWANCE_LAMPORTS) return "the wallet would spend more SOL than planned";
  return null;
}
