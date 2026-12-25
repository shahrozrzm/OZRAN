import { ok, route, clientIp } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { getFee } from "@/lib/server/fees";
import { receiptNo } from "@/lib/finance/receipt-no";
import { isOffensiveName } from "@/lib/market/moderation";

const DAYS = 30;

/**
 * Public transparency figures. Everything here is either an on-chain record OZRAN verified before storing it
 * (tokens, fee receipts) or a public count. Payer wallets are not listed: each receipt links to its transaction instead.
 * Fees are platform revenue; user funds never pass through OZRAN and are never counted here.
 */
export const GET = route(async (req) => {
  await enforceRateLimit(`transparency:${clientIp(req)}`, 30, 60_000);
  const data = await cached("platform:transparency", 60_000, async () => {
    const since = new Date(Date.now() - DAYS * 86_400_000);
    const [tokensByNet, users, projects, vaults, daily, feeTotal, fee30, refunded, receipts, recent, fee] = await Promise.all([
      db.token.groupBy({ by: ["network"], _count: { _all: true } }),
      db.user.count({ where: { status: { not: "DELETED" } } }),
      db.project.count({ where: { status: "APPROVED" } }),
      db.vault.count({ where: { custody: "SQUADS_V4", verifiedAt: { not: null } } }),
      db.$queryRaw<{ day: string; network: string; n: bigint }[]>`
        select to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') as day, network::text as network, count(*) as n
        from "Token" where "createdAt" >= ${since} group by 1, 2 order by 1`,
      db.feeReceipt.aggregate({ where: { network: "mainnet" }, _sum: { lamports: true }, _count: { _all: true } }),
      db.feeReceipt.aggregate({ where: { network: "mainnet", paidAt: { gte: since } }, _sum: { lamports: true }, _count: { _all: true } }),
      db.feeRefund.aggregate({ where: { receipt: { network: "mainnet" } }, _sum: { lamports: true } }),
      db.feeReceipt.findMany({ where: { network: "mainnet" }, orderBy: { paidAt: "desc" }, take: 10, select: { network: true, number: true, mainnetNumber: true, lamports: true, signature: true, paidAt: true, mint: true } }),
      db.token.findMany({ where: { NOT: { metadata: { removedAt: { not: null } } } }, orderBy: { createdAt: "desc" }, take: 30, select: { mint: true, network: true, name: true, symbol: true, createdAt: true, createSignature: true, metadata: { select: { image: true } } } }),
      getFee("token_creation", "mainnet"),
    ]);
    const days: { day: string; mainnet: number; devnet: number }[] = [];
    for (let i = DAYS - 1; i >= 0; i--) days.push({ day: new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10), mainnet: 0, devnet: 0 });
    for (const r of daily) {
      const d = days.find((x) => x.day === r.day);
      if (d) d[r.network === "mainnet" ? "mainnet" : "devnet"] = Number(r.n);
    }
    const count = (n: string) => tokensByNet.find((t) => t.network === n)?._count._all ?? 0;
    return {
      counts: { tokensMainnet: count("mainnet"), tokensDevnet: count("devnet"), users, projects, vaults },
      daily: days,
      fees: {
        treasury: fee.configured ? fee.treasury : null,
        totalLamports: (feeTotal._sum.lamports ?? 0n).toString(),
        totalCount: feeTotal._count._all,
        refundedLamports: (refunded._sum.lamports ?? 0n).toString(),
        last30Lamports: (fee30._sum.lamports ?? 0n).toString(),
        last30Count: fee30._count._all,
        receipts: receipts.map((r) => ({ receipt: receiptNo(r), lamports: r.lamports.toString(), signature: r.signature, paidAt: r.paidAt.toISOString(), mint: r.mint })),
      },
      recent: recent
        .filter((t) => !isOffensiveName(t.name, t.symbol))
        .slice(0, 12)
        .map((t) => ({ mint: t.mint, network: t.network, name: t.name, symbol: t.symbol, createdAt: t.createdAt.toISOString(), signature: t.createSignature, image: t.metadata?.image ?? null })),
      generatedAt: new Date().toISOString(),
    };
  });
  return ok(data);
});
