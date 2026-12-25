import { ok, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { receiptsOf } from "@/lib/server/fee-receipts";

/** The signed-in user's own fee receipts, also those paid with a linked wallet before signing in. */
export const GET = route(async () => {
  const { user } = await requireUser();
  const items = await db.feeReceipt.findMany({ where: await receiptsOf(user.id), orderBy: { paidAt: "desc" }, take: 200 });
  return ok(serialize({ items }));
});
