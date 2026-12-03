import { z } from "zod";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser } from "@/lib/server/session";
import { rpc } from "@/lib/server/rpc";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { zSignature } from "@/lib/server/validators";
import { getPrices } from "@/lib/market";
import { JUPITER_PROGRAMS, swapDeltas, type SwapTx } from "@/lib/trade/record";

/**
 * Records a swap in the user's history — only from on-chain data. The amounts are derived from the
 * transaction's balance changes; nothing the browser reports about amounts is used.
 */
export const POST = route(async (req) => {
  const { user } = await requireActiveUser();
  const { signature } = await parseJson(req, z.object({ signature: zSignature }));
  const existing = await db.tradingHistory.findUnique({ where: { signature } });
  if (existing) return ok({ trade: serialize(existing) });

  let tx: SwapTx | null = null;
  for (let i = 0; i < 6 && !tx; i++) {
    tx = await rpc<SwapTx | null>("mainnet", "getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
    if (!tx) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!tx) throw Errors.badRequest("Transaction not found yet. It will not be recorded until it is confirmed on-chain.");
  const payer = tx.transaction.message.accountKeys[0]?.pubkey;
  const wallet = await db.wallet.findFirst({ where: { userId: user.id, address: payer } });
  if (!wallet) throw Errors.forbidden("This transaction was not paid by one of your linked wallets");

  if (tx.meta?.err) {
    await db.transaction.upsert({ where: { signature_network: { signature, network: "mainnet" } }, update: {}, create: { userId: user.id, network: "mainnet", signature, kind: "swap", status: "FAILED", wallet: payer, feeLamports: BigInt(tx.meta.fee), error: "Transaction failed on-chain" } });
    await notify(user.id, "TX_FAILED", { title: "notifications.txFailed.title", body: "notifications.txFailed.body", data: { kind: "swap" }, href: "/app/trade/history" });
    throw Errors.badRequest("The swap failed on-chain. No tokens were exchanged; only the network fee was charged.");
  }
  if (!tx.transaction.message.instructions.some((i) => JUPITER_PROGRAMS.has(i.programId))) throw Errors.badRequest("Not a Jupiter swap transaction");
  const d = swapDeltas(tx, payer);
  if (!d) throw Errors.badRequest("Could not determine the swapped amounts from the transaction");

  const prices = await getPrices([d.outputMint]).catch(() => ({} as Record<string, { usdPrice: number; decimals: number }>));
  const p = prices[d.outputMint];
  const usdValue = p ? (Number(d.outAmount) / 10 ** p.decimals) * p.usdPrice : null;

  const trade = await db.$transaction(async (t) => {
    await t.transaction.upsert({ where: { signature_network: { signature, network: "mainnet" } }, update: { status: "CONFIRMED" }, create: { userId: user.id, network: "mainnet", signature, kind: "swap", status: "CONFIRMED", wallet: payer, feeLamports: BigInt(tx!.meta!.fee), meta: { inputMint: d.inputMint, outputMint: d.outputMint } } });
    return t.tradingHistory.create({ data: { userId: user.id, network: "mainnet", wallet: payer, signature, inputMint: d.inputMint, outputMint: d.outputMint, inAmount: d.inAmount.toString(), outAmount: d.outAmount.toString(), route: "jupiter", usdValue } });
  });
  await notify(user.id, "TX_CONFIRMED", { title: "notifications.txConfirmed.title", body: "notifications.txConfirmed.body", data: { kind: "swap" }, href: "/app/trade/history" });
  await audit({ action: "trade.swap_recorded", category: "tx", actorId: user.id, targetType: "TradingHistory", targetId: trade.id, meta: { signature } });
  return ok({ trade: serialize(trade) });
});
