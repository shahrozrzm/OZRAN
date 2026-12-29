import "server-only";
import { fetchJson } from "@/lib/market/http";
import { jupiterBase, jupiterHeaders } from "@/lib/market/providers/jupiter";

/**
 * Jupiter Swap (v1) and Trigger (limit order) APIs. The server only requests unsigned transactions
 * for the user's public key; it never holds keys or signs. Quotes are always re-fetched server-side,
 * so the client cannot inject a manipulated route or amount.
 */
export interface JupQuote {
  inputMint: string; inAmount: string; outputMint: string; outAmount: string; otherAmountThreshold: string;
  swapMode: "ExactIn" | "ExactOut"; slippageBps: number; priceImpactPct: string;
  routePlan: { swapInfo: { ammKey: string; label: string; inputMint: string; outputMint: string; inAmount: string; outAmount: string }; percent: number }[];
  contextSlot?: number; timeTaken?: number;
}

const PRIORITY: Record<string, number | "auto"> = { auto: "auto", low: 10_000, medium: 100_000, high: 1_000_000 };
/** Upper bound for a user-chosen priority fee: 0.01 SOL. */
export const MAX_CUSTOM_PRIORITY_LAMPORTS = 10_000_000;

export function priorityLamports(priority: string): number | "auto" {
  const m = /^custom:(\d{1,10})$/.exec(priority);
  if (m) return Math.min(Number(m[1]), MAX_CUSTOM_PRIORITY_LAMPORTS) || "auto";
  return PRIORITY[priority] ?? "auto";
}

export async function jupQuote(p: { inputMint: string; outputMint: string; amount: string; slippageBps: number; platformFeeBps?: number }) {
  const q = new URLSearchParams({ inputMint: p.inputMint, outputMint: p.outputMint, amount: p.amount, slippageBps: String(p.slippageBps), restrictIntermediateTokens: "true" });
  if (p.platformFeeBps) q.set("platformFeeBps", String(p.platformFeeBps));
  return fetchJson<JupQuote>("jupiter", `${jupiterBase()}/swap/v1/quote?${q}`, { headers: jupiterHeaders(), timeoutMs: 10_000 });
}

export async function jupSwapTransaction(quote: JupQuote, user: string, priority: string, feeAccount?: string | null) {
  const level = priorityLamports(priority);
  const body = {
    quoteResponse: quote,
    userPublicKey: user,
    wrapAndUnwrapSol: true,
    dynamicComputeUnitLimit: true,
    dynamicSlippage: false,
    ...(feeAccount ? { feeAccount } : {}),
    prioritizationFeeLamports: level === "auto" ? { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: "medium" } } : level,
  };
  return fetchJson<{ swapTransaction: string; lastValidBlockHeight: number; prioritizationFeeLamports?: number; simulationError?: unknown }>("jupiter", `${jupiterBase()}/swap/v1/swap`, {
    method: "POST", headers: { ...jupiterHeaders(), "Content-Type": "application/json" }, body: JSON.stringify(body), timeoutMs: 15_000,
  });
}

export interface TriggerOrder {
  orderKey: string; userPubkey: string; inputMint: string; outputMint: string;
  makingAmount: string; takingAmount: string; remainingMakingAmount: string; remainingTakingAmount: string;
  rawMakingAmount: string; rawTakingAmount: string; expiredAt: string | null; createdAt: string; updatedAt: string; status: string;
  openTx?: string; closeTx?: string; trades?: unknown[];
}

export async function triggerCreate(p: { maker: string; inputMint: string; outputMint: string; makingAmount: string; takingAmount: string; expiredAt?: number }) {
  return fetchJson<{ order: string; transaction: string; requestId: string }>("jupiter", `${jupiterBase()}/trigger/v1/createOrder`, {
    method: "POST", headers: { ...jupiterHeaders(), "Content-Type": "application/json" }, timeoutMs: 15_000,
    body: JSON.stringify({ inputMint: p.inputMint, outputMint: p.outputMint, maker: p.maker, payer: p.maker, params: { makingAmount: p.makingAmount, takingAmount: p.takingAmount, ...(p.expiredAt ? { expiredAt: String(p.expiredAt) } : {}) }, computeUnitPrice: "auto" }),
  });
}

export async function triggerExecute(signedTransaction: string, requestId: string) {
  return fetchJson<{ signature: string; status: "Success" | "Failed"; error?: string; code?: number }>("jupiter", `${jupiterBase()}/trigger/v1/execute`, {
    method: "POST", headers: { ...jupiterHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ signedTransaction, requestId }), timeoutMs: 30_000,
  });
}

export async function triggerCancel(maker: string, order: string) {
  return fetchJson<{ transaction: string; requestId: string }>("jupiter", `${jupiterBase()}/trigger/v1/cancelOrder`, {
    method: "POST", headers: { ...jupiterHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ maker, order, computeUnitPrice: "auto" }), timeoutMs: 15_000,
  });
}

export async function triggerOrders(user: string, status: "active" | "history", page = 1) {
  const q = new URLSearchParams({ user, orderStatus: status, page: String(page) });
  return fetchJson<{ orders: TriggerOrder[]; totalPages: number; page: number; totalItems?: number }>("jupiter", `${jupiterBase()}/trigger/v1/getTriggerOrders?${q}`, { headers: jupiterHeaders(), timeoutMs: 10_000 });
}

/**
 * Jupiter Recurring (DCA) API, time-based. The user's input tokens sit in Jupiter's on-chain program, never with OZRAN;
 * the user signs the create and cancel transactions. Jupiter itself enforces its minimums (e.g. 50 USD per order).
 */
export interface RecurringOrder {
  orderKey: string; userPubkey?: string; inputMint: string; outputMint: string;
  inDeposited?: string; inWithdrawn?: string; inUsed?: string; outReceived?: string; outWithdrawn?: string;
  inAmountPerCycle?: string; cycleFrequency?: string | number; createdAt: string; updatedAt?: string;
  openTx?: string; closeTx?: string; userClosed?: boolean; trades?: unknown[];
}

const jpost = <T>(path: string, body: unknown, timeoutMs = 15_000) =>
  fetchJson<T>("jupiter", `${jupiterBase()}${path}`, { method: "POST", headers: { ...jupiterHeaders(), "Content-Type": "application/json" }, body: JSON.stringify(body), timeoutMs });

export async function recurringCreate(p: { user: string; inputMint: string; outputMint: string; inAmount: bigint; numberOfOrders: number; intervalSec: number }) {
  return jpost<{ requestId: string; transaction: string }>("/recurring/v1/createOrder", {
    user: p.user, inputMint: p.inputMint, outputMint: p.outputMint,
    params: { time: { inAmount: Number(p.inAmount), numberOfOrders: p.numberOfOrders, interval: p.intervalSec, minPrice: null, maxPrice: null, startAt: null } },
  });
}

export async function recurringExecute(signedTransaction: string, requestId: string) {
  return jpost<{ signature: string; status: "Success" | "Failed"; order?: string; error?: string }>("/recurring/v1/execute", { signedTransaction, requestId }, 30_000);
}

export async function recurringCancel(user: string, order: string) {
  return jpost<{ requestId: string; transaction: string }>("/recurring/v1/cancelOrder", { order, recurringType: "time", user });
}

export async function recurringOrders(user: string, status: "active" | "history", page = 1) {
  const q = new URLSearchParams({ user, orderStatus: status, recurringType: "time", includeFailedTx: "false", page: String(page) });
  return fetchJson<{ time?: RecurringOrder[]; totalPages: number; page: number; totalItems?: number }>("jupiter", `${jupiterBase()}/recurring/v1/getRecurringOrders?${q}`, { headers: jupiterHeaders(), timeoutMs: 10_000 });
}

/** One instruction as Jupiter's /swap-instructions returns it. */
export type JupIx = { programId: string; accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string };
export interface JupSwapInstructions {
  computeBudgetInstructions: JupIx[]; setupInstructions: JupIx[]; swapInstruction: JupIx; cleanupInstruction?: JupIx | null;
  otherInstructions?: JupIx[]; addressLookupTableAddresses: string[];
}

/** Swap as separate instructions, so the copy-trading executor can wrap them in a Swig sign instruction. */
export async function jupSwapInstructions(quote: JupQuote, user: string) {
  return fetchJson<JupSwapInstructions>("jupiter", `${jupiterBase()}/swap/v1/swap-instructions`, {
    method: "POST", headers: { ...jupiterHeaders(), "Content-Type": "application/json" }, timeoutMs: 15_000,
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: user, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, dynamicSlippage: false }),
  });
}

/** A quote with a bounded route size (fewer accounts), for transactions that must also fit a wrapper instruction. */
export async function jupQuoteCompact(p: { inputMint: string; outputMint: string; amount: string; slippageBps: number; maxAccounts: number }) {
  const q = new URLSearchParams({ inputMint: p.inputMint, outputMint: p.outputMint, amount: p.amount, slippageBps: String(p.slippageBps), restrictIntermediateTokens: "true", maxAccounts: String(p.maxAccounts) });
  return fetchJson<JupQuote>("jupiter", `${jupiterBase()}/swap/v1/quote?${q}`, { headers: jupiterHeaders(), timeoutMs: 10_000 });
}
