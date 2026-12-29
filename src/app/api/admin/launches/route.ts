import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { CURVE_PHASES } from "@/lib/launchpad/curve-phase";

const SIZE = 25;
/** Curve launches (with their migration state) and tokens created here. Numbers come from the indexer, not from the chain. */
export const GET = route(async (req) => {
  await requirePermission("admin.projects.view");
  const q = parseQuery(req, z.object({
    view: z.enum(["curves", "tokens"]).default("curves"),
    filter: z.enum(["all", "attention", "hidden", ...CURVE_PHASES]).default("all"),
    q: z.string().trim().max(64).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
  }));
  const page = { take: SIZE, skip: (q.page - 1) * SIZE };
  const text = q.q ? { contains: q.q, mode: "insensitive" as const } : null;
  if (q.view === "tokens") {
    const where = text ? { OR: [{ mint: q.q }, { creatorWallet: q.q }, { name: text }, { symbol: text }] } : {};
    const [tokens, total] = await Promise.all([
      db.token.findMany({ where, ...page, orderBy: { createdAt: "desc" }, select: { id: true, mint: true, network: true, program: true, name: true, symbol: true, creatorWallet: true, createdAt: true } }),
      db.token.count({ where }),
    ]);
    return ok(serialize({ curves: [], tokens, total, attention: 0 }));
  }
  const stuck = { phase: { in: ["MIGRATION_FAILED" as const, "MANUAL_INTERVENTION" as const] } };
  const where = {
    ...(q.filter === "all" ? {} : q.filter === "attention" ? stuck : q.filter === "hidden" ? { hidden: true } : { phase: q.filter }),
    ...(text ? { OR: [{ address: q.q }, { mint: q.q }, { creator: q.q }, { tokenName: text }, { tokenSymbol: text }] } : {}),
  };
  const [curves, total, attention] = await Promise.all([
    db.bondingCurve.findMany({
      where, ...page, orderBy: { createdAtChain: "desc" },
      select: { id: true, address: true, mint: true, network: true, creator: true, tokenName: true, tokenSymbol: true, phase: true, hidden: true, migrationAttempts: true, nextMigrationAt: true, lastMigrationError: true, createdAtChain: true },
    }),
    db.bondingCurve.count({ where }),
    db.bondingCurve.count({ where: stuck }),
  ]);
  return ok(serialize({ curves, tokens: [], total, attention }));
});
