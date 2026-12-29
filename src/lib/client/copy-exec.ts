"use client";
import { PublicKey, type Connection } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { api } from "@/lib/client/api";
import { sendWithWallet, waitForConfirmation } from "@/lib/client/send-tx";
import { verifySwapTx } from "@/lib/client/verify-server-tx";
import { buildSwapIxs, findSolPools, quoteExactIn } from "@/lib/solana/cpmm";
import { NATIVE_MINT } from "@/lib/solana/constants";

type Wallet = Pick<WalletContextState, "publicKey" | "sendTransaction">;
export type CopyPlan = { network: "devnet" | "mainnet"; side: "buy" | "sell"; mint: string; amountIn: bigint; slippageBps: number };
/** `feeLamports`: the OZRAN swap fee this copy would carry (Mainnet SOL pairs only, when enabled). */
export type CopyPreview = { amountIn: bigint; out: bigint; minOut: bigint; route: string; priceImpactPct: number | null; feeLamports: bigint; feeBps: number };

/** Quote for the copy, from Jupiter (Mainnet) or the deepest Raydium CPMM SOL pool (Devnet). */
export async function previewCopy(connection: Connection, p: CopyPlan): Promise<CopyPreview> {
  if (p.network === "mainnet") {
    const [inputMint, outputMint] = p.side === "buy" ? [NATIVE_MINT, p.mint] : [p.mint, NATIVE_MINT];
    const r = await api<{ platformFee?: { lamports: string; bps: number } | null; quote: { inAmount: string; outAmount: string; otherAmountThreshold: string; priceImpactPct?: string; routePlan: { swapInfo: { label: string } }[] } }>(`/api/trade/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${p.amountIn}&slippageBps=${p.slippageBps}`);
    return { amountIn: BigInt(r.quote.inAmount), out: BigInt(r.quote.outAmount), minOut: BigInt(r.quote.otherAmountThreshold), route: r.quote.routePlan.map((x) => x.swapInfo.label).join(" → ") || "Jupiter", priceImpactPct: r.quote.priceImpactPct != null && Number.isFinite(Number(r.quote.priceImpactPct)) ? Number(r.quote.priceImpactPct) * 100 : null, feeLamports: BigInt(r.platformFee?.lamports ?? "0"), feeBps: r.platformFee?.bps ?? 0 };
  }
  const [pool] = await findSolPools(connection, new PublicKey(p.mint));
  if (!pool) throw new Error("NO_DEVNET_POOL");
  const q = quoteExactIn(pool, p.side, p.amountIn, p.slippageBps);
  if (!q) throw new Error("NO_QUOTE");
  return { amountIn: q.amountIn, out: q.out, minOut: q.minOut, route: "Raydium CPMM (Devnet)", priceImpactPct: q.priceImpactPct, feeLamports: 0n, feeBps: 0 };
}

/**
 * Builds the copy transaction for the user's own wallet, checks it against the preview the user saw (amount,
 * slippage, OZRAN fee, simulated balances), and asks the wallet to sign. The caller records a confirmed Mainnet copy
 * with `useRecordTrade`, which says so when that fails (BUG-125).
 */
export async function executeCopy(connection: Connection, wallet: Wallet, p: CopyPlan, shown: CopyPreview) {
  if (!wallet.publicKey) throw new Error("WALLET_NOT_CONNECTED");
  if (p.network === "mainnet") {
    const [inputMint, outputMint] = p.side === "buy" ? [NATIVE_MINT, p.mint] : [p.mint, NATIVE_MINT];
    const r = await api<{ transaction: string; lastValidBlockHeight: number; quote: { inAmount: string; outAmount: string; otherAmountThreshold: string; slippageBps: number; swapMode?: string }; platformFee: { lamports: string; treasury: string } | null }>("/api/trade/swap", { method: "POST", json: { inputMint, outputMint, amount: p.amountIn.toString(), slippageBps: p.slippageBps, wallet: wallet.publicKey.toBase58() } });
    const vtx = await verifySwapTx(connection, { b64: r.transaction, wallet: wallet.publicKey.toBase58(), inputMint, outputMint, amount: p.amountIn, slippageBps: p.slippageBps, quote: r.quote, platformFee: r.platformFee, shownFeeBps: shown.feeBps, shownMinOut: shown.minOut });
    const signature = await wallet.sendTransaction(vtx, connection, { maxRetries: 3 });
    const ok = await waitForConfirmation(connection, signature, r.lastValidBlockHeight);
    return { signature, confirmed: ok };
  }
  const [pool] = await findSolPools(connection, new PublicKey(p.mint));
  if (!pool) throw new Error("NO_DEVNET_POOL");
  const q = quoteExactIn(pool, p.side, p.amountIn, p.slippageBps);
  if (!q) throw new Error("NO_QUOTE");
  if (q.minOut * 100n < shown.minOut * 98n) throw new Error("TX_REJECTED: The price moved since you confirmed; review the new quote");
  const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, buildSwapIxs({ owner: wallet.publicKey, state: pool, side: p.side, amountIn: q.amountIn, minOut: q.minOut }));
  return { signature, confirmed: await waitForConfirmation(connection, signature, lastValidBlockHeight) };
}
