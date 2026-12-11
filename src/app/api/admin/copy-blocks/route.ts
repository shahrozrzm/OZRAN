import { z } from "zod";
import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { zAddress } from "@/lib/server/validators";

/**
 * Copy-trading block-list (docs/COPY_BOT_UPGRADE_PLAN.md, stage A): the automated executors never buy a listed token
 * and never copy a buy from a listed leader. Sells are never blocked, so a user can always exit.
 */
const MAX_ROWS = 500;

export const GET = route(async () => {
  await requirePermission("admin.settings.manage");
  const rows = await db.copyBlock.findMany({ orderBy: { createdAt: "desc" }, take: MAX_ROWS });
  return ok(serialize({ rows }));
});

export const POST = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const b = await parseJson(req, z.object({
    kind: z.enum(["leader", "mint"]),
    value: zAddress,
    network: z.enum(["devnet", "mainnet"]).nullable(),
    reason: z.string().trim().min(3).max(200),
  }));
  if ((await db.copyBlock.count()) >= MAX_ROWS) throw Errors.badRequest("The block-list is full");
  // One row per address. Blocking it again on another network (or on all) widens that row to all networks; the same
  // or a narrower block changes nothing.
  const existing = await db.copyBlock.findUnique({ where: { kind_value: { kind: b.kind, value: b.value } } });
  if (existing) {
    if (existing.network === null || existing.network === b.network) throw Errors.conflict("This address is already blocked");
    const row = await db.copyBlock.update({ where: { id: existing.id }, data: { network: null, reason: b.reason } });
    await audit({ action: "admin.copyBlock.widened", category: "config", severity: "warning", actorId: user.id, targetType: "CopyBlock", targetId: row.id, meta: { kind: b.kind, value: b.value, from: existing.network, to: "all", reason: b.reason } });
    return ok({ row: serialize(row) });
  }
  const row = await db.copyBlock.create({ data: { ...b, createdById: user.id } })
    .catch((e: { code?: string }) => { if (e.code === "P2002") throw Errors.conflict("This address is already blocked"); throw e; });
  await audit({ action: "admin.copyBlock.added", category: "config", severity: "warning", actorId: user.id, targetType: "CopyBlock", targetId: row.id, meta: { kind: b.kind, value: b.value, network: b.network, reason: b.reason } });
  return ok({ row: serialize(row) });
});
