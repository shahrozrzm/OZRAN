import { z } from "zod";
import { Errors, ok, parseJson, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { audit } from "@/lib/server/audit";
import { feeTreasuries } from "@/lib/server/fees";
import { notify } from "@/lib/server/notify";
import { rpc } from "@/lib/server/rpc";
import { receiptNo } from "@/lib/finance/receipt-no";
import { refundTransfer, type SwapTx } from "@/lib/trade/record";
import { fromBaseUnits } from "@/lib/utils";

/**
 * Record of a fee that was paid back (CR-12). OZRAN holds no key and sends nothing: the owner sends the SOL from the fee
 * wallet in their own wallet, then staff enter that transaction here. The amount, the sender, the recipient and the time are
 * read from the network, and the customer is told.
 */
export const POST = route(async (req) => {
  const { user } = await requirePermission("admin.fees.manage");
  await enforceRateLimit(`admin-refund:${user.id}`, 30, 3_600_000);
  const b = await parseJson(req, z.object({
    receiptId: z.string().min(1).max(64), signature: z.string().trim().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/),
    reason: z.string().trim().min(3).max(500), ticketId: z.string().min(1).max(64).optional(),
  }));
  const r = await db.feeReceipt.findUnique({ where: { id: b.receiptId } });
  if (!r) throw Errors.notFound("Receipt");
  if (b.ticketId && !(await db.supportTicket.findFirst({ where: { id: b.ticketId, receiptId: r.id }, select: { id: true } }))) throw Errors.notFound("Ticket");

  const tx = await rpc<SwapTx | null>(r.network, "getTransaction", [b.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "finalized" }]);
  if (!tx) throw Errors.badRequest("The network does not show this transaction as final yet. Wait a minute and try again.");
  if (tx.meta?.err) throw Errors.badRequest("This transaction failed on the network, so nothing was paid back.");
  const paid = refundTransfer(tx, [r.treasury, ...(await feeTreasuries(r.network))], r.payerWallet);
  if (!paid) throw Errors.badRequest("This transaction sends no SOL from an OZRAN fee wallet to the wallet that paid.");
  const refundedAt = tx.blockTime ? new Date(tx.blockTime * 1000) : new Date();
  if (refundedAt < r.paidAt) throw Errors.badRequest("This transaction is older than the payment.");

  const row = await db.feeRefund.create({ data: { receiptId: r.id, ticketId: b.ticketId, signature: b.signature, fromWallet: paid.fromWallet, toWallet: r.payerWallet, lamports: paid.lamports, reason: b.reason, refundedAt, createdById: user.id } })
    .catch((e: { code?: string }) => { throw e.code === "P2002" ? Errors.conflict("This transaction is already recorded.") : e; });
  const receipt = receiptNo(r);
  await audit({ action: "admin.refund.recorded", category: "admin", severity: "warning", actorId: user.id, targetType: "FeeReceipt", targetId: r.id, meta: { receipt, network: r.network, lamports: paid.lamports.toString(), signature: b.signature } });
  const owner = r.userId ?? (await db.wallet.findUnique({ where: { address: r.payerWallet }, select: { userId: true } }))?.userId;
  if (owner) await notify(owner, "ACCOUNT_UPDATE", { title: "notifications.feeRefund.title", body: "notifications.feeRefund.body", data: { receipt, amount: fromBaseUnits(paid.lamports, 9) }, href: `/app/receipts/${r.id}` }, { always: true }).catch(() => null);
  return ok({ refund: serialize(row) });
});

/** Takes back a wrong entry, for example one made for another receipt. The audit log keeps everything it said. */
export const DELETE = route(async (req) => {
  const { user } = await requirePermission("admin.fees.manage");
  const { id } = parseQuery(req, z.object({ id: z.string().min(1).max(64) }));
  const row = await db.feeRefund.delete({ where: { id } }).catch((e: { code?: string }) => { throw e.code === "P2025" ? Errors.notFound("Refund") : e; });
  await audit({ action: "admin.refund.removed", category: "admin", severity: "warning", actorId: user.id, targetType: "FeeReceipt", targetId: row.receiptId, meta: { lamports: row.lamports.toString(), signature: row.signature, fromWallet: row.fromWallet, toWallet: row.toWallet, reason: row.reason, refundedAt: row.refundedAt.toISOString(), recordedAt: row.createdAt.toISOString() } });
  return ok({ removed: true });
});
