import { z } from "zod";
import { ok, parseQuery, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { db } from "@/lib/server/db";
import { locksForMint, readLock, upsertLock } from "@/lib/server/curves";
import { lockJson } from "@/lib/server/curve-views";

/**
 * Public: OZRAN locker locks (each read from the program's own account) for a mint or a wallet, or one lock by
 * address. Locks elsewhere are not listed here; the pages call them "not verified by OZRAN".
 */
export const GET = route(async (req) => {
  await enforceRateLimit(`locks:${clientIp(req)}`, 60, 60_000);
  const q = parseQuery(req, z.object({ network: zNetwork.default("devnet"), mint: zAddress.optional(), wallet: zAddress.optional(), address: zAddress.optional() }));
  if (q.address) {
    const l = await readLock(q.network, q.address);
    if (!l) throw Errors.notFound("Lock");
    return ok({ items: [lockJson(await upsertLock(q.network, l))] });
  }
  if (q.mint) return ok({ items: (await locksForMint(q.network, q.mint)).map(lockJson) });
  if (q.wallet) {
    const rows = await db.tokenLockRecord.findMany({ where: { network: q.network, OR: [{ funder: q.wallet }, { beneficiary: q.wallet }] }, orderBy: { endAt: "asc" }, take: 200 });
    return ok({ items: rows.map(lockJson) });
  }
  throw Errors.badRequest("Give a mint, a wallet or a lock address");
});
