import { ok, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

/** The signed-in user's own fee receipts. */
export const GET = route(async () => {
  const { user } = await requireUser();
  const items = await db.feeReceipt.findMany({ where: { userId: user.id }, orderBy: { paidAt: "desc" }, take: 200 });
  return ok(serialize({ items }));
});
