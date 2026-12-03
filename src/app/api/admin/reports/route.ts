import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { csvResponse } from "@/lib/server/csv";

const KINDS = ["signups", "tokens", "transactions", "trades", "fees", "projects"] as const;

/**
 * Daily series + CSV exports. "fees" = platform fees paid to the treasury, verified on-chain when each
 * token creation was confirmed. Swap volume is user activity, not revenue, and is labelled as such.
 */
export const GET = route(async (req) => {
  const { user } = await requirePermission("admin.reports.view");
  const q = parseQuery(req, z.object({ kind: z.enum(KINDS), days: z.coerce.number().int().min(1).max(365).default(30), format: z.enum(["json", "csv"]).default("json") }));
  const from = new Date(Date.now() - q.days * 86400_000);

  if (q.format === "csv") {
    await audit({ action: "admin.report.exported", category: "admin", actorId: user.id, meta: { kind: q.kind, days: q.days } });
    const name = `ozran-${q.kind}-${q.days}d.csv`;
    switch (q.kind) {
      case "signups": {
        const r = await db.user.findMany({ where: { createdAt: { gte: from } }, select: { id: true, createdAt: true, status: true, accounts: { select: { provider: true } }, _count: { select: { wallets: true } } }, orderBy: { createdAt: "asc" } });
        return csvResponse(name, ["user_id", "created_at", "status", "oauth_providers", "wallets"], r.map((u) => [u.id, u.createdAt, u.status, u.accounts.map((a) => a.provider).join(" "), u._count.wallets]));
      }
      case "tokens": {
        const r = await db.token.findMany({ where: { createdAt: { gte: from } }, orderBy: { createdAt: "asc" } });
        return csvResponse(name, ["created_at", "network", "mint", "symbol", "name", "program", "decimals", "creator_wallet", "signature"], r.map((t) => [t.createdAt, t.network, t.mint, t.symbol, t.name, t.program, t.decimals, t.creatorWallet, t.createSignature]));
      }
      case "transactions": {
        const r = await db.transaction.findMany({ where: { createdAt: { gte: from } }, orderBy: { createdAt: "asc" }, take: 100_000 });
        return csvResponse(name, ["created_at", "network", "kind", "status", "wallet", "signature", "network_fee_lamports", "error"], r.map((t) => [t.createdAt, t.network, t.kind, t.status, t.wallet, t.signature, t.feeLamports?.toString(), t.error]));
      }
      case "trades": {
        const r = await db.tradingHistory.findMany({ where: { createdAt: { gte: from } }, orderBy: { createdAt: "asc" }, take: 100_000 });
        return csvResponse(name, ["created_at", "network", "wallet", "signature", "input_mint", "input_base_units", "output_mint", "output_base_units", "usd_value_at_record"], r.map((t) => [t.createdAt, t.network, t.wallet, t.signature, t.inputMint, t.inAmount.toFixed(0), t.outputMint, t.outAmount.toFixed(0), t.usdValue?.toString()]));
      }
      case "fees": {
        const r = await db.transaction.findMany({ where: { kind: "token_create", status: "CONFIRMED", createdAt: { gte: from } }, orderBy: { createdAt: "asc" } });
        return csvResponse(name, ["created_at", "network", "signature", "payer_wallet", "platform_fee_lamports", "mint"], r.filter((t) => Number((t.meta as { platformFeeLamports?: string } | null)?.platformFeeLamports ?? 0) > 0).map((t) => { const m = t.meta as { platformFeeLamports?: string; mint?: string }; return [t.createdAt, t.network, t.signature, t.wallet, m.platformFeeLamports, m.mint]; }));
      }
      case "projects": {
        const r = await db.project.findMany({ where: { createdAt: { gte: from } }, orderBy: { createdAt: "asc" } });
        return csvResponse(name, ["created_at", "slug", "name", "status", "network", "token_mint", "featured", "reviewed_at"], r.map((p) => [p.createdAt, p.slug, p.name, p.status, p.network, p.tokenMint, p.featured, p.reviewedAt]));
      }
    }
  }

  // JSON: one daily series for the chart (UTC days).
  const table = { signups: `"User"`, tokens: `"Token"`, transactions: `"Transaction"`, trades: `"TradingHistory"`, projects: `"Project"`, fees: `"Transaction"` }[q.kind];
  const value = q.kind === "fees" ? `coalesce(sum((meta->>'platformFeeLamports')::numeric), 0)::text` : `count(*)::text`;
  const filter = q.kind === "fees" ? `and kind = 'token_create' and status = 'CONFIRMED'` : "";
  const rows = await db.$queryRawUnsafe<{ day: Date; value: string }[]>(
    `select date_trunc('day', "createdAt" at time zone 'UTC') as day, ${value} as value from ${table} where "createdAt" >= $1 ${filter} group by 1 order by 1`, from);
  const byDay = new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), r.value]));
  const series: { day: string; value: string }[] = [];
  for (let d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())); d <= new Date(); d = new Date(d.getTime() + 86400_000)) {
    const k = d.toISOString().slice(0, 10); series.push({ day: k, value: byDay.get(k) ?? "0" });
  }
  return ok(serialize({ kind: q.kind, days: q.days, unit: q.kind === "fees" ? "lamports" : "count", series }));
});
