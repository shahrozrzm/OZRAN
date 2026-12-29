import { z } from "zod";
import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

/** Create a poll (admin.settings.manage). Polls are wallet-based and non-binding. */
export const POST = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const b = await parseJson(req, z.object({
    title: z.string().trim().min(5).max(120), description: z.string().trim().min(10).max(3000),
    options: z.array(z.string().trim().min(1).max(80)).min(2).max(10),
    startsAt: z.coerce.date(), endsAt: z.coerce.date(),
  }));
  if (b.endsAt.getTime() <= b.startsAt.getTime() || b.endsAt.getTime() <= Date.now()) throw Errors.badRequest("The poll must end after it starts, and in the future.");
  if (new Set(b.options.map((o) => o.toLowerCase())).size !== b.options.length) throw Errors.badRequest("Options must be different.");
  const p = await db.govProposal.create({ data: { ...b, createdById: user.id } });
  await audit({ action: "admin.governance.created", category: "admin", actorId: user.id, targetType: "GovProposal", targetId: p.id, meta: { title: b.title, options: b.options.length } });
  return ok({ item: serialize(p) });
});

/** Close a poll early. Votes are never edited or removed. */
export const PATCH = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const { id } = await parseJson(req, z.object({ id: z.string().min(1).max(40) }));
  const r = await db.govProposal.updateMany({ where: { id, closedAt: null }, data: { closedAt: new Date() } });
  if (!r.count) throw Errors.notFound("Poll");
  await audit({ action: "admin.governance.closed", category: "admin", actorId: user.id, targetType: "GovProposal", targetId: id });
  return ok({ closed: true });
});
