import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { rpc } from "@/lib/server/rpc";
import { audit } from "@/lib/server/audit";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { reconcileReceipt, summarizeReconcile, unverifiedReceipt } from "@/lib/finance/reconcile";
import type { SwapTx } from "@/lib/trade/record";

/**
 * Fee reconciliation: re-reads recent revenue-ledger receipts from the chain and checks that each one is backed by
 * a successful transaction in which the recorded payer sent exactly the recorded lamports to the recorded treasury.
 * Read-only: it changes no receipt. Discrepancies are returned and written to the audit log. A receipt whose transaction
 * could not be read (RPC error) is returned as "unverified", not as missing, and is not a discrepancy.
 */
export const GET = route(async (req) => {
  const { user } = await requirePermission("admin.reports.view");
  await enforceRateLimit(`reconcile:${user.id}`, 6, 600_000);
  const { network, days, limit } = parseQuery(req, z.object({
    network: z.enum(["devnet", "mainnet"]).default("devnet"),
    days: z.coerce.number().int().min(1).max(90).default(7),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }));
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db.feeReceipt.findMany({
    where: { network, paidAt: { gte: since } }, orderBy: { paidAt: "desc" }, take: limit,
    select: { id: true, network: true, number: true, mainnetNumber: true, signature: true, payerWallet: true, treasury: true, lamports: true, feeKey: true },
  });
  const results = [];
  for (const r of rows) {
    try {
      const tx = await rpc<SwapTx | null>(network, "getTransaction", [r.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
      results.push(reconcileReceipt(r, tx));
    } catch (e) {
      results.push(unverifiedReceipt(r, (e as Error).message));
    }
  }
  const summary = summarizeReconcile(results);
  if (summary.discrepancy) {
    await audit({ action: "finance.reconcile.discrepancy", category: "security", severity: "warning", actorId: user.id, targetType: "FeeReceipt", meta: { network, days, counts: summary.counts, ids: results.filter((r) => r.status !== "match" && r.status !== "unverified").map((r) => r.id).slice(0, 20) } });
  }
  return ok({ network, since: since.toISOString(), summary, results });
});
