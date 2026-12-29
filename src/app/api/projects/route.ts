import { z } from "zod";
import { randomBytes } from "node:crypto";
import { ok, parseJson, parseQuery, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { requireActiveUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { publicProject } from "@/lib/server/projects";
import { audit } from "@/lib/server/audit";
import { ProjectInput, slugify } from "@/lib/launchpad/schema";

/** Public directory: approved projects only. */
export const GET = route(async (req) => {
  const q = parseQuery(req, z.object({ q: z.string().max(64).optional(), network: z.enum(["devnet", "mainnet"]).optional(), page: z.coerce.number().int().min(1).max(100).default(1) }));
  const where = {
    status: "APPROVED" as const,
    ...(q.network ? { network: q.network } : {}),
    ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" as const } }, { tokenSymbol: { contains: q.q, mode: "insensitive" as const } }] } : {}),
  };
  const [items, total] = await Promise.all([
    db.project.findMany({ where, include: { launches: { orderBy: { startsAt: "desc" }, take: 1 } }, orderBy: [{ featured: "desc" }, { createdAt: "desc" }], take: 24, skip: (q.page - 1) * 24 }),
    db.project.count({ where }),
  ]);
  return ok(serialize({ items: items.map(publicProject), total, page: q.page }));
});

export const POST = route(async (req) => {
  const { user } = await requireActiveUser();
  await enforceRateLimit(`project-create:${user.id}`, 10, 24 * 3600_000);
  const b = await parseJson(req, ProjectInput);
  const token = b.tokenMint ? await db.token.findUnique({ where: { mint_network: { mint: b.tokenMint, network: b.network } } }) : null;
  const p = await withUserLock(user.id, async (tx) => {
    if ((await tx.project.count({ where: { ownerId: user.id } })) >= 20) throw Errors.badRequest("Project limit reached (20)");
    return tx.project.create({ data: { ...b, slug: `${slugify(b.name)}-${randomBytes(3).toString("hex")}`, ownerId: user.id, tokenId: token?.creatorId === user.id ? token.id : null } });
  });
  await audit({ action: "project.created", category: "user", actorId: user.id, targetType: "Project", targetId: p.id });
  return ok({ project: serialize(p) }, { status: 201 });
});
