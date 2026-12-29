import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { requireUser } from "@/lib/server/session";
import { zAddress, zText } from "@/lib/server/validators";

export const GET = route(async () => {
  const { user } = await requireUser();
  return ok({ wallets: await db.watchedWallet.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }) });
});

export const POST = route(async (req) => {
  const { user } = await requireUser();
  const b = await parseJson(req, z.object({ address: zAddress, label: zText(48).pipe(z.string().min(1)), notify: z.boolean().default(false) }));
  const w = await withUserLock(user.id, async (tx) => {
    if ((await tx.watchedWallet.count({ where: { userId: user.id } })) >= 50) throw Errors.badRequest("You can track up to 50 wallets");
    return tx.watchedWallet.upsert({
      where: { userId_address: { userId: user.id, address: b.address } },
      update: { label: b.label, notify: b.notify },
      create: { userId: user.id, address: b.address, label: b.label, notify: b.notify },
    });
  });
  return ok({ wallet: w }, { status: 201 });
});
