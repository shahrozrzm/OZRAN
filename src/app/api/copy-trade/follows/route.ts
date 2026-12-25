import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { requireActiveUser, requireUser } from "@/lib/server/session";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { serializeFollow, zFollowSettings } from "@/lib/copy-trade/follow";
import { assertServiceOpen } from "@/lib/server/mainnet-gate";

export const GET = route(async () => {
  const { user } = await requireUser();
  const follows = await db.copyFollow.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  return ok({ follows: follows.map(serializeFollow) });
});

export const POST = route(async (req) => {
  const { user } = await requireActiveUser(); // a restricted account cannot start copying a wallet
  const b = await parseJson(req, zFollowSettings.extend({ address: zAddress, network: zNetwork }));
  assertServiceOpen("copy-following", b.network);
  if (await db.wallet.findFirst({ where: { userId: user.id, address: b.address } })) throw Errors.badRequest("You cannot follow your own wallet");
  const { address, network, ...settings } = b;
  const f = await withUserLock(user.id, async (tx) => {
    if ((await tx.copyFollow.count({ where: { userId: user.id } })) >= 25) throw Errors.badRequest("You can follow up to 25 wallets");
    return tx.copyFollow.upsert({
      where: { userId_address_network: { userId: user.id, address, network } },
      update: settings,
      create: { userId: user.id, address, network, ...settings },
    });
  });
  return ok({ follow: serializeFollow(f) }, { status: 201 });
});
