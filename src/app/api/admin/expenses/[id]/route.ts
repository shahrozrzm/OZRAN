import { z } from "zod";
import { Errors, ok, parseJson, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

/** Void an expense (with a reason). Voiding cannot be undone; enter a corrected row instead. */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requirePermission("admin.fees.manage");
  const { reason } = await parseJson(req, z.object({ reason: z.string().trim().min(5).max(300) }));
  const id = (await params).id;
  const res = await db.expense.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidedById: user.id, voidReason: reason } });
  if (!res.count) {
    if (!(await db.expense.findUnique({ where: { id } }))) throw Errors.notFound("Expense");
    throw Errors.conflict("Already voided");
  }
  await audit({ action: "admin.expense.voided", category: "admin", severity: "warning", actorId: user.id, targetType: "Expense", targetId: id, meta: { reason } });
  return ok({ item: serialize(await db.expense.findUniqueOrThrow({ where: { id } })) });
});
