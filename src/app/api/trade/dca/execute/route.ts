import { z } from "zod";
import { VersionedTransaction } from "@solana/web3.js";
import { BASE_PROGRAMS, PROGRAMS, WALLET_ADDED_PROGRAMS, topLevelPrograms } from "@/lib/solana/inspect-tx";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { getSession } from "@/lib/server/session";
import { db } from "@/lib/server/db";
import { onceMore } from "@/lib/server/db-errors";
import { audit } from "@/lib/server/audit";
import { publicEnv } from "@/lib/env";
import { recurringExecute } from "@/lib/trade/jupiter";

/**
 * Relays a transaction the USER already signed in their wallet to Jupiter for submission
 * (required by the Recurring API). The server cannot alter it: any change would invalidate the signature.
 */
export const POST = route(async (req) => {
  await enforceRateLimit(`dca-exec:${clientIp(req)}`, 20, 60_000);
  const b = await parseJson(req, z.object({ signedTransaction: z.string().min(100).max(4000), requestId: z.string().min(1).max(200), kind: z.enum(["create", "cancel"]), order: z.string().max(64).optional() }));
  // Mainnet switch off: no new orders, but cancelling an existing one must always work so funds are never stuck.
  if (b.kind === "create" && !publicEnv.mainnetEnabled) throw Errors.unavailable("Recurring orders require Mainnet, which is disabled on this deployment");
  let tx: VersionedTransaction;
  try { tx = VersionedTransaction.deserialize(Buffer.from(b.signedTransaction, "base64")); } catch { throw Errors.badRequest("Invalid transaction"); }
  const payer = tx.message.staticAccountKeys[0]?.toBase58();
  if (!tx.signatures[0] || tx.signatures[0].every((x) => x === 0)) throw Errors.badRequest("Transaction is not signed");
  // Only forward Jupiter order transactions: this endpoint is not a general-purpose relay.
  const allowed = new Set<string>([...BASE_PROGRAMS, ...WALLET_ADDED_PROGRAMS, PROGRAMS.jupiterRecurring]);
  if (topLevelPrograms(tx.message).some((p) => !allowed.has(p))) throw Errors.badRequest("Not a Jupiter recurring order transaction");
  const r = await upstream(() => recurringExecute(b.signedTransaction, b.requestId));
  const ctx = await getSession();
  if (ctx && r.signature) {
    const owns = await db.wallet.findFirst({ where: { userId: ctx.user.id, address: payer } });
    if (owns) {
      await onceMore(() => db.transaction.upsert({
        where: { signature_network: { signature: r.signature, network: "mainnet" } }, update: {},
        create: { userId: ctx.user.id, network: "mainnet", signature: r.signature, kind: "dca_order", status: r.status === "Success" ? "CONFIRMED" : "FAILED", wallet: payer!, error: r.status === "Success" ? null : r.error ?? "Failed", meta: { action: b.kind, order: b.order ?? null } },
      }));
      await audit({ action: `trade.dca_${b.kind}`, category: "tx", actorId: ctx.user.id, meta: { signature: r.signature, status: r.status } });
    }
  }
  if (r.status !== "Success") throw Errors.badRequest(r.error ?? "Jupiter could not submit the transaction");
  return ok({ signature: r.signature });
});
