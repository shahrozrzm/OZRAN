import { z } from "zod";
import { ok, parseJson, route, Errors, clientIp, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { onceMore } from "@/lib/server/db-errors";
import { getSession } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { rpc } from "@/lib/server/rpc";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { zSignature } from "@/lib/server/validators";
import type { SwapTx } from "@/lib/trade/record";
import { readSwap, saveSwapReceipt, saveTrade } from "@/lib/server/swap-records";

/**
 * Records a swap, only from on-chain data. The amounts are derived from the transaction's balance changes; nothing the
 * browser reports about amounts is used.
 *
 * - The OZRAN fee, if the chain shows one, gets a numbered receipt for everybody, signed in or not (CR-07). Paid without
 *   signing in, it belongs to the account that owns the paying wallet, now or once that wallet signs in.
 * - The trade history is for signed-in people and their own linked wallets.
 *
 * Accepted: Jupiter swaps (Mainnet) and Raydium CPMM pool trades (Devnet and Mainnet).
 */
export const POST = route(async (req) => {
  const ctx = await getSession();
  const user = ctx && ctx.user.status !== "RESTRICTED" ? ctx.user : null;
  await enforceRateLimit(`trade-record:${user?.id ?? clientIp(req)}`, 30, 60_000);
  const { signature, network } = await parseJson(req, z.object({ signature: zSignature, network: z.enum(["devnet", "mainnet"]).default("mainnet") }));
  // A signature is unique across networks; only one record is ever kept, and only its owner may see it.
  const recorded = async () => {
    const row = user && (await db.tradingHistory.findUnique({ where: { signature } }));
    if (row && row.userId !== user.id) throw Errors.conflict("This transaction was already recorded");
    return row || null;
  };
  const existing = await recorded();
  if (existing) return ok({ trade: serialize(existing) });

  let tx: SwapTx | null = null;
  for (let i = 0; i < 6 && !tx; i++) {
    tx = await rpc<SwapTx | null>(network, "getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
    if (!tx) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!tx) throw Errors.badRequest("Transaction not found yet. It will not be recorded until it is confirmed on-chain.");
  // Only swaps are recorded here, failed or not: anything else from the same wallet is not this route's business.
  const swap = await readSwap(network, signature, tx);
  if (!swap) throw Errors.badRequest("Not a supported swap transaction");
  const receipt = swap.fee !== null;
  await saveSwapReceipt(swap);
  if (!user) return ok({ trade: null, receipt });

  const { payer } = swap;
  if (!(await db.wallet.findFirst({ where: { userId: user.id, address: payer } }))) throw Errors.forbidden("This transaction was not paid by one of your linked wallets");
  if (tx.meta?.err) {
    const feeLamports = BigInt(tx.meta.fee);
    await onceMore(() => db.transaction.upsert({ where: { signature_network: { signature, network } }, update: {}, create: { userId: user.id, network, signature, kind: "swap", status: "FAILED", wallet: payer, feeLamports, error: "Transaction failed on-chain" } }));
    await notify(user.id, "TX_FAILED", { title: "notifications.txFailed.title", body: "notifications.txFailed.body", data: { kind: "swap" }, href: "/app/trade/history" });
    throw Errors.badRequest("The swap failed on-chain. No tokens were exchanged; only the network fee was charged.");
  }
  let trade;
  try {
    trade = await saveTrade(swap, user.id);
  } catch (e) {
    // Two record requests for the same new swap at once (a retry, a second tab, the fee scan): the other one recorded it.
    if ((e as { code?: string }).code !== "P2002") throw e;
    const row = await recorded();
    if (!row) throw Errors.conflict("This transaction was already recorded");
    return ok({ trade: serialize(row), receipt });
  }
  if (!trade) throw Errors.badRequest("Could not determine the swapped amounts from the transaction");
  await notify(user.id, "TX_CONFIRMED", { title: "notifications.txConfirmed.title", body: "notifications.txConfirmed.body", data: { kind: "swap" }, href: "/app/trade/history" });
  await audit({ action: "trade.swap_recorded", category: "tx", actorId: user.id, targetType: "TradingHistory", targetId: trade.id, meta: { signature } });
  return ok({ trade: serialize(trade), receipt });
});
