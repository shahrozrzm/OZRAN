import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { listTransactions } from "@/lib/server/tx-center";

/** The signed-in user's transactions from every OZRAN record (token creations, swaps, curve trades, vault actions). */
export const GET = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`txcenter:${user.id}`, 60, 60_000);
  const q = parseQuery(req, z.object({ before: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date").optional() }));
  return ok(serialize(await listTransactions(user.id, { before: q.before ? new Date(q.before) : undefined })));
});
