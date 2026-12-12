import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { csvResponse } from "@/lib/server/csv";
import { rpc } from "@/lib/server/rpc";
import { getFee } from "@/lib/server/fees";
import { fromBaseUnits } from "@/lib/utils";
import { PERIODS, endOfUtcDay, formatMoney, periodRange, summarize } from "@/lib/finance/ledger";

/**
 * Revenue ledger. Every row is a FeeReceipt: a platform fee the chain showed arriving in the treasury,
 * inside the transaction that delivered the service. Mainnet rows are real revenue; Devnet rows are test SOL
 * with no value and are always reported separately. User funds are never part of this report.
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
    page: z.coerce.number().int().min(1).max(5000).default(1),
    format: z.enum(["json", "csv"]).default("json"),
  }));
  if (q.period) { const r = periodRange(q.period, new Date()); q.from = r.from ?? undefined; q.to = r.to; }
  const where = { network: q.network, ...(q.from || q.to ? { paidAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}) } as const;

  if (q.format === "csv") {
    const rows = await db.feeReceipt.findMany({ where, orderBy: { paidAt: "asc" }, take: 100_000 });
    await audit({ action: "admin.revenue.exported", category: "admin", actorId: user.id, meta: { rows: rows.length, network: q.network } });
    return csvResponse(`ozran-revenue-${q.network}.csv`,
      ["receipt_no", "paid_at_utc", "network", "fee", "amount_sol", "amount_lamports", "payer_wallet", "treasury", "signature", "description"],
      rows.map((r) => [r.number, r.paidAt, r.network, r.feeKey, fromBaseUnits(r.lamports, 9), r.lamports.toString(), r.payerWallet, r.treasury, r.signature, r.description]));
  }

  const [items, total, sum, monthly, fee, bySource, expenses] = await Promise.all([
    db.feeReceipt.findMany({ where, orderBy: { paidAt: "desc" }, take: 25, skip: (q.page - 1) * 25 }),
    db.feeReceipt.count({ where }),
    db.feeReceipt.aggregate({ where, _sum: { lamports: true } }),
    db.$queryRaw<{ month: string; lamports: string; n: bigint }[]>`
      select to_char(date_trunc('month', "paidAt"), 'YYYY-MM') as month, sum("lamports")::text as lamports, count(*) as n
      from "FeeReceipt" where network = ${q.network}::"Network" group by 1 order by 1 desc limit 24`,
    getFee("token_creation", q.network),
    db.feeReceipt.groupBy({ by: ["feeKey"], where, _sum: { lamports: true }, _count: { _all: true } }),
    db.expense.findMany({ where: q.from || q.to ? { incurredAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: endOfUtcDay(q.to) } : {}) } } : {}, select: { currency: true, amount: true, category: true, voidedAt: true } }),
  ]);
  const fin = summarize(sum._sum.lamports ?? 0n, expenses);

  // Live on-chain balance of every treasury that has received fees, plus the one configured now.
  const treasuries = [...new Set([...(await db.feeReceipt.findMany({ where: { network: q.network }, distinct: ["treasury"], select: { treasury: true } })).map((r) => r.treasury), ...(fee.treasury ? [fee.treasury] : [])])];
  const balances = await Promise.all(treasuries.map(async (address) => {
    try { return { address, lamports: String((await rpc<{ value: number }>(q.network, "getBalance", [address, { commitment: "confirmed" }])).value), current: address === fee.treasury }; }
    catch { return { address, lamports: null, current: address === fee.treasury }; }
  }));

  return ok(serialize({
    network: q.network, items, total, page: q.page, pageSize: 25,
    totalLamports: (sum._sum.lamports ?? 0n).toString(),
    period: q.period ?? null,
    bySource: bySource.map((b) => ({ feeKey: b.feeKey, lamports: (b._sum.lamports ?? 0n).toString(), count: b._count._all })).sort((a, b) => (BigInt(b.lamports) > BigInt(a.lamports) ? 1 : -1)),
    // Expenses are not per network; the SOL net result is only meaningful against Mainnet revenue.
    finance: {
      expensesUsd: formatMoney(fin.expensesUsdCents, "USD"), expensesLamports: fin.expensesLamports.toString(),
      netLamports: q.network === "mainnet" ? fin.netLamports.toString() : null, expenseCount: fin.count,
      byCategory: Object.entries(fin.byCategory).map(([category, v]) => ({ category, usd: formatMoney(v.USD, "USD"), lamports: v.SOL.toString() })),
    },
    monthly: monthly.map((m) => ({ month: m.month, lamports: m.lamports, count: Number(m.n) })),
    treasuries: balances,
    currentFee: { lamports: fee.lamports.toString(), treasury: fee.treasury, configured: fee.configured },
  }));
});
