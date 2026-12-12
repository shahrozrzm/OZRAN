import { z } from "zod";
import { ok, parseQuery, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { db } from "@/lib/server/db";
import { cached } from "@/lib/market/cache";
import { rpc } from "@/lib/server/rpc";
import { readCurve, upsertCurve } from "@/lib/server/curves";
import { curveJson, lockJson } from "@/lib/server/curve-views";
import { serializeCurve } from "@/lib/launchpad/curve";

type Ctx = { params: Promise<{ address: string }> };

/** Public: one curve — the indexed row, the live on-chain account, migration history and verified locks of its token. */
export const GET = route<Ctx>(async (req, { params }) => {
  await enforceRateLimit(`curve:${clientIp(req)}`, 120, 60_000);
  const address = zAddress.parse((await params).address);
  const { network } = parseQuery(req, z.object({ network: zNetwork.default("devnet") }));
  // Live state from the chain (cached 5 s), so the page never trades on a stale index.
  const live = await cached(`curve:live:${network}:${address}`, 5_000, () => readCurve(network, address));
  if (!live) throw Errors.notFound("Curve");
  const row = await upsertCurve(network, live);
  const [migrations, locks, project] = await Promise.all([
    db.curveMigration.findMany({ where: { curveId: row.id }, orderBy: { startedAt: "desc" }, take: 20 }),
    db.tokenLockRecord.findMany({ where: { network, mint: row.mint }, orderBy: { endAt: "asc" } }),
    row.projectId ? db.project.findUnique({ where: { id: row.projectId }, select: { slug: true, name: true, status: true, disclosures: true, tokenomics: true } }) : null,
  ]);
  const supply = await cached(`supply:${network}:${row.mint}`, 60_000, () => rpc<{ value: { amount: string } }>(network, "getTokenSupply", [row.mint]).then((r) => r.value.amount)).catch(() => null);
  return ok({
    curve: curveJson(row), chain: serializeCurve(live), now: Math.floor(Date.now() / 1000), supply,
    migrations: migrations.map((m) => ({ attempt: m.attempt, status: m.status, trigger: m.trigger, signature: m.signature, error: m.error, startedAt: m.startedAt.toISOString(), finishedAt: m.finishedAt?.toISOString() ?? null })),
    locks: locks.map(lockJson),
    // Only a listed project is linked; its review is a listing decision, not an audit.
    project: project && project.status === "APPROVED" ? { slug: project.slug, name: project.name, status: project.status, disclosures: project.disclosures, tokenomics: project.tokenomics } : null,
  });
});
