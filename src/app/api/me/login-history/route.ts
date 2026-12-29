import { ok, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

export const GET = route(async () => {
  const { user } = await requireUser();
  const addresses = user.wallets.map((w) => w.address);
  const events = await db.loginEvent.findMany({
    where: { OR: [{ userId: user.id }, { identifier: { in: [...addresses, ...(user.email ? [user.email] : [])] } }] },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, method: true, success: true, reason: true, ipAddress: true, userAgent: true, newDevice: true, createdAt: true },
  });
  return ok({ events });
});
