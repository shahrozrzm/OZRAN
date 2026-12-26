import { z } from "zod";
import { csvCell } from "@/lib/server/csv";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { getTokensByIds } from "@/lib/market";
import { knownMints } from "@/lib/server/known-mints";

export const GET = route(async (req) => {
  const { user } = await requireUser();
  const q = parseQuery(req, z.object({ page: z.coerce.number().int().min(1).max(500).default(1), mint: z.string().max(44).optional(), format: z.enum(["json", "csv"]).default("json") }));
  const take = q.format === "csv" ? 5000 : 25;
  const where = { userId: user.id, ...(q.mint ? { OR: [{ inputMint: q.mint }, { outputMint: q.mint }] } : {}) };
  const [items, total] = await Promise.all([
    db.tradingHistory.findMany({ where, orderBy: { createdAt: "desc" }, take, skip: q.format === "csv" ? 0 : (q.page - 1) * take }),
    db.tradingHistory.count({ where }),
  ]);
  const mints = [...new Set(items.flatMap((i) => [i.inputMint, i.outputMint]))];
  const [own, tokens] = await Promise.all([knownMints(mints), mints.length ? getTokensByIds(mints.slice(0, 100)).catch(() => []) : []]);
  const info: Record<string, { symbol: string | null; decimals: number | null; icon: string | null }> = Object.fromEntries(tokens.map((t) => [t.id, { symbol: t.symbol, decimals: t.decimals ?? null, icon: t.icon ?? null }]));
  for (const [mint, f] of own) info[mint] = { symbol: f.symbol, decimals: f.decimals, icon: info[mint]?.icon ?? null };
  if (q.format === "csv") {
    const rows = [["date", "signature", "wallet", "input_mint", "input_symbol", "input_amount_base_units", "output_mint", "output_symbol", "output_amount_base_units", "usd_value_at_record"].join(",")];
    for (const i of items) rows.push([i.createdAt.toISOString(), i.signature, i.wallet, i.inputMint, info[i.inputMint]?.symbol, i.inAmount.toFixed(0), i.outputMint, info[i.outputMint]?.symbol, i.outAmount.toFixed(0), i.usdValue?.toString()].map(csvCell).join(","));
    return new Response(rows.join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="ozran-trades.csv"` } });
  }
  return ok(serialize({ items, total, page: q.page, pageSize: take, tokens: info }));
});
