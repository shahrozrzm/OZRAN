import { z } from "zod";
import { ok, parseQuery, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { db } from "@/lib/server/db";

/** Public: indexed trades of a curve, newest first (cursor = `before`, an ISO time). */
export const GET = route<{ params: Promise<{ address: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`curve-trades:${clientIp(req)}`, 120, 60_000);
  const address = zAddress.parse((await params).address);
  const q = parseQuery(req, z.object({ network: zNetwork.default("devnet"), before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(50), trader: z.string().optional() }));
  const curve = await db.bondingCurve.findUnique({ where: { address_network: { address, network: q.network } }, select: { id: true } });
  if (!curve) throw Errors.notFound("Curve");
  const rows = await db.curveTrade.findMany({
    where: { curveId: curve.id, ...(q.before ? { ts: { lt: new Date(q.before) } } : {}), ...(q.trader ? { trader: zAddress.parse(q.trader) } : {}) },
    orderBy: [{ ts: "desc" }, { eventIndex: "desc" }], take: q.limit,
  });
  return ok({
    items: rows.map((t) => ({ signature: t.signature, trader: t.trader, isBuy: t.isBuy, solAmount: t.solAmount.toString(), tokenAmount: t.tokenAmount.toString(), platformFee: t.platformFee.toString(), creatorFee: t.creatorFee.toString(), vs: t.vs.toString(), vt: t.vt.toString(), ts: t.ts.toISOString() })),
    next: rows.length === q.limit ? rows[rows.length - 1].ts.toISOString() : null,
  });
});
