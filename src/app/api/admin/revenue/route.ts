import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { csvResponse } from "@/lib/server/csv";
import { rpc } from "@/lib/server/rpc";
import { ledgerSearch, PAYMENT } from "@/lib/server/fee-receipts";
import { getFee } from "@/lib/server/fees";
import { fromBaseUnits } from "@/lib/utils";
import { PERIODS, endOfUtcDay, formatMoney, periodRange, summarize } from "@/lib/finance/ledger";
import { parseReceiptNo, receiptNo } from "@/lib/finance/receipt-no";

/**
 * Revenue ledger. Every row is a FeeReceipt: a platform fee the chain showed arriving in the treasury,
 * inside the transaction that delivered the service. Mainnet rows are real revenue; Devnet rows are test SOL
 * with no value and are always reported separately. User funds are never part of this report.
 * With `q` (a receipt number, a wallet or a transaction) the answer is only the payments found and their totals.
 */
export const GET = route(async (req) => {
  const { user, permissions } = await requirePermission("admin.access");
  if (!permissions.includes("admin.reports.view") && !permissions.includes("admin.fees.view")) {
    await requirePermission("admin.reports.view");
  }
  const q = parseQuery(req, z.object({
    network: z.enum(["devnet", "mainnet"]).default("mainnet"),
    from: z.coerce.date().optional(), to: z.coerce.date().optional(),
    period: z.enum(PERIODS).optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).max(5000).default(1),
    format: z.enum(["json", "csv"]).default("json"),
  }));
  if (q.period) { const r = periodRange(q.period, new Date()); q.from = r.from ?? undefined; q.to = r.to; }
  const range = (to = q.to) => (q.from || to ? { ...(q.from && { gte: q.from }), ...(to && { lte: to }) } : undefined);
  // A receipt number says itself which network it belongs to.
  const network = (q.q && parseReceiptNo(q.q)?.network) || q.network;
  const about = { ...(q.q && ledgerSearch(q.q)), network };
  const where = { ...about, paidAt: range() };

  if (q.format === "csv") {
    const rows = await db.feeReceipt.findMany({ where, orderBy: { paidAt: "asc" }, take: 100_000, select: { ...PAYMENT, feeKey: true, solUsd: true, usdValue: true, termsVersion: true } });
    await audit({ action: "admin.revenue.exported", category: "admin", actorId: user.id, meta: { rows: rows.length, network } });
    return csvResponse(`ozran-revenue-${network}.csv`,
      ["receipt_no", "paid_at_utc", "network", "fee", "amount_sol", "amount_lamports", "sol_price_usd_at_payment", "value_usd_at_payment", "refunded_sol", "refunded_at_utc", "refund_signatures", "payer_wallet", "treasury", "signature", "terms_version", "description"],
      rows.map((r) => [
        receiptNo(r), r.paidAt, r.network, r.feeKey, fromBaseUnits(r.lamports, 9), r.lamports.toString(), r.solUsd?.toString(), r.usdValue?.toString(),
        r.refunds.length ? fromBaseUnits(r.refunds.reduce((sum, x) => sum + x.lamports, 0n), 9) : "", r.refunds.map((x) => x.refundedAt.toISOString()).join(" "), r.refunds.map((x) => x.signature).join(" "),
        r.payerWallet, r.treasury, r.signature, r.termsVersion, r.description,
      ]));
  }

  const [items, sum, refunds] = await Promise.all([
    db.feeReceipt.findMany({ where, orderBy: { paidAt: "desc" }, take: 25, skip: (q.page - 1) * 25, select: { ...PAYMENT, feeKey: true, usdValue: true } }),
    db.feeReceipt.aggregate({ where, _sum: { lamports: true, usdValue: true }, _count: { _all: true, usdValue: true } }),
    // Money goes out in the period in which it is paid back, whenever the fee came in.
    db.feeRefund.aggregate({ where: { receipt: about, refundedAt: range() }, _sum: { lamports: true }, _count: { _all: true } }),
  ]);
  const totalLamports = sum._sum.lamports ?? 0n, refundedLamports = refunds._sum.lamports ?? 0n;
  const ledger = {
    network, items, total: sum._count._all, page: q.page, pageSize: 25, totalLamports,
    refunds: { lamports: refundedLamports, count: refunds._count._all },
    // Dollars at the time of each payment. A payment without a known price is counted, not guessed.
    usd: { value: sum._sum.usdValue?.toFixed(2) ?? null, missing: sum._count._all - sum._count.usdValue },
  };
  if (q.q) return ok(serialize(ledger));

  const [monthly, fee, bySource, expenses] = await Promise.all([
    db.$queryRaw<{ month: string; lamports: string; count: number; refunded: string; usd: string | null }[]>`
      select month, coalesce(sum(paid), 0)::text as lamports, count(paid)::int as count, coalesce(sum(back), 0)::text as refunded, round(sum(usd), 2)::text as usd from (
        select to_char("paidAt", 'YYYY-MM') as month, "lamports" as paid, null::bigint as back, "usdValue" as usd from "FeeReceipt" where "network" = ${q.network}::"Network"
        union all
        select to_char(f."refundedAt", 'YYYY-MM'), null, f."lamports", null from "FeeRefund" f join "FeeReceipt" r on r."id" = f."receiptId" where r."network" = ${q.network}::"Network"
      ) x group by 1 order by 1 desc limit 24`,
    getFee("token_creation", q.network),
    db.feeReceipt.groupBy({ by: ["feeKey"], where, _sum: { lamports: true }, _count: { _all: true } }),
    db.expense.findMany({ where: { incurredAt: range(q.to && endOfUtcDay(q.to)) }, select: { currency: true, amount: true, category: true, voidedAt: true } }),
  ]);
  const fin = summarize(totalLamports, expenses, refundedLamports);

  // Live on-chain balance of every treasury that has received fees, plus the one configured now.
  const treasuries = [...new Set([...(await db.feeReceipt.findMany({ where: { network: q.network }, distinct: ["treasury"], select: { treasury: true } })).map((r) => r.treasury), ...(fee.treasury ? [fee.treasury] : [])])];
  const balances = await Promise.all(treasuries.map(async (address) => {
    try { return { address, lamports: String((await rpc<{ value: number }>(q.network, "getBalance", [address, { commitment: "confirmed" }])).value), current: address === fee.treasury }; }
    catch { return { address, lamports: null, current: address === fee.treasury }; }
  }));

  return ok(serialize({
    ...ledger, period: q.period ?? null,
    bySource: bySource.map((b) => ({ feeKey: b.feeKey, lamports: (b._sum.lamports ?? 0n).toString(), count: b._count._all })).sort((a, b) => (BigInt(b.lamports) > BigInt(a.lamports) ? 1 : -1)),
    // Expenses are not per network; the SOL net result is only meaningful against Mainnet revenue.
    finance: {
      expensesUsd: formatMoney(fin.expensesUsdCents, "USD"), expensesLamports: fin.expensesLamports.toString(),
      netLamports: q.network === "mainnet" ? fin.netLamports.toString() : null, expenseCount: fin.count,
      byCategory: Object.entries(fin.byCategory).map(([category, v]) => ({ category, usd: formatMoney(v.USD, "USD"), lamports: v.SOL.toString() })),
    },
    monthly, treasuries: balances,
    currentFee: { lamports: fee.lamports.toString(), treasury: fee.treasury, configured: fee.configured },
  }));
});
