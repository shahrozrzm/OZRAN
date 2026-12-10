import { z } from "zod";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser } from "@/lib/server/session";
import { rpc } from "@/lib/server/rpc";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { zSignature } from "@/lib/server/validators";
import { getPrices } from "@/lib/market";
import { JUPITER_PROGRAMS, feeTransferLamports, swapDeltas, type SwapTx } from "@/lib/trade/record";
import { getFee } from "@/lib/server/fees";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { CPMM } from "@/lib/solana/cpmm";

/**
 * Records a swap in the user's history — only from on-chain data. The amounts are derived from the
 * transaction's balance changes; nothing the browser reports about amounts is used.
 *
 * Accepted: Jupiter swaps (Mainnet) and Raydium CPMM pool trades (Devnet and Mainnet). The OZRAN fee is whatever the
 * chain shows was transferred to the configured treasury in that transaction, and gets a numbered receipt.
 */
export const POST = route(async (req) => {
  const { user } = await requireActiveUser();
  const { signature, network } = await parseJson(req, z.object({ signature: zSignature, network: z.enum(["devnet", "mainnet"]).default("mainnet") }));
  const existing = await db.tradingHistory.findUnique({ where: { signature } });
  // A signature is unique across networks; only one record is ever kept.
  if (existing) return ok({ trade: serialize(existing) });

  let tx: SwapTx | null = null;
  for (let i = 0; i < 6 && !tx; i++) {
    tx = await rpc<SwapTx | null>(network, "getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
    if (!tx) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!tx) throw Errors.badRequest("Transaction not found yet. It will not be recorded until it is confirmed on-chain.");
  const payer = tx.transaction.message.accountKeys[0]?.pubkey;
  const wallet = await db.wallet.findFirst({ where: { userId: user.id, address: payer } });
  if (!wallet) throw Errors.forbidden("This transaction was not paid by one of your linked wallets");

  if (tx.meta?.err) {
    await db.transaction.upsert({ where: { signature_network: { signature, network } }, update: {}, create: { userId: user.id, network, signature, kind: "swap", status: "FAILED", wallet: payer, feeLamports: BigInt(tx.meta.fee), error: "Transaction failed on-chain" } });
    await notify(user.id, "TX_FAILED", { title: "notifications.txFailed.title", body: "notifications.txFailed.body", data: { kind: "swap" }, href: "/app/trade/history" });
    throw Errors.badRequest("The swap failed on-chain. No tokens were exchanged; only the network fee was charged.");
  }
  const programs = tx.transaction.message.instructions.map((i) => i.programId);
  const viaJupiter = network === "mainnet" && programs.some((p) => JUPITER_PROGRAMS.has(p));
  const viaPool = programs.includes(CPMM[network].programId.toBase58());
  if (!viaJupiter && !viaPool) throw Errors.badRequest("Not a supported swap transaction");
  const d = swapDeltas(tx, payer);
  if (!d) throw Errors.badRequest("Could not determine the swapped amounts from the transaction");
  // The OZRAN fee, if any, as the chain shows it: a transfer from the payer to the treasury in this transaction.
  // It is kept out of the traded amounts and recorded once in the revenue ledger.
  const treasury = (await getFee("trading_bps", network)).treasury;
  const feePaid = treasury ? feeTransferLamports(tx, payer, treasury) : 0n;
  if (feePaid > 0n) {
    if (d.inputMint === NATIVE_MINT) d.inAmount -= feePaid;
    else if (d.outputMint === NATIVE_MINT) d.outAmount += feePaid;
  }

  const prices = await getPrices([d.outputMint]).catch(() => ({} as Record<string, { usdPrice: number; decimals: number }>));
  const p = prices[d.outputMint];
  const usdValue = p ? (Number(d.outAmount) / 10 ** p.decimals) * p.usdPrice : null;

  const trade = await db.$transaction(async (t) => {
    await t.transaction.upsert({ where: { signature_network: { signature, network } }, update: { status: "CONFIRMED" }, create: { userId: user.id, network, signature, kind: "swap", status: "CONFIRMED", wallet: payer, feeLamports: BigInt(tx!.meta!.fee), meta: { inputMint: d.inputMint, outputMint: d.outputMint } } });
    if (feePaid > 0n && treasury) {
      await t.feeReceipt.upsert({
        where: { signature_network_feeKey: { signature, network, feeKey: "trading_bps" } },
        update: {},
        create: { feeKey: "trading_bps", network, userId: user.id, payerWallet: payer, treasury, lamports: feePaid, signature, paidAt: tx!.blockTime ? new Date(tx!.blockTime * 1000) : new Date(), description: `Swap service fee (${d.inputMint === NATIVE_MINT ? "SOL → " + d.outputMint : d.inputMint + " → SOL"})` },
      });
    }
    return t.tradingHistory.create({ data: { userId: user.id, network, wallet: payer, signature, inputMint: d.inputMint, outputMint: d.outputMint, inAmount: d.inAmount.toString(), outAmount: d.outAmount.toString(), route: viaJupiter ? "jupiter" : "raydium-cpmm", usdValue: network === "mainnet" ? usdValue : null } });
  });
  await notify(user.id, "TX_CONFIRMED", { title: "notifications.txConfirmed.title", body: "notifications.txConfirmed.body", data: { kind: "swap" }, href: "/app/trade/history" });
  await audit({ action: "trade.swap_recorded", category: "tx", actorId: user.id, targetType: "TradingHistory", targetId: trade.id, meta: { signature } });
  return ok({ trade: serialize(trade) });
});
