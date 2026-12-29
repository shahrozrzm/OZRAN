import { z } from "zod";
import { ok, route, serialize, parseQuery } from "@/lib/server/api";
import { requireApiKey } from "@/lib/server/api-keys";
import { listTransactions } from "@/lib/server/tx-center";

/** Developer API: the key owner's recorded transactions, newest first (scope transactions:read). */
export const GET = route(async (req) => {
  const { userId } = await requireApiKey(req, "transactions:read");
  const q = parseQuery(req, z.object({
    before: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date").optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  }));
  return ok(serialize(await listTransactions(userId, { before: q.before ? new Date(q.before) : undefined, limit: q.limit })));
});
