import { z } from "zod";
import { ok, parseQuery, route, ipKey } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { recurringOrders } from "@/lib/trade/jupiter";
import { tokenNames } from "@/lib/server/token-names";
import { zAddress } from "@/lib/server/validators";

/** Active or past recurring (DCA) orders for a wallet, read from Jupiter. */
export const GET = route(async (req) => {
  await enforceRateLimit(`dca-orders:${ipKey(req)}`, 60, 60_000);
  const q = parseQuery(req, z.object({ wallet: zAddress, status: z.enum(["active", "history"]).default("active"), page: z.coerce.number().int().min(1).max(100).default(1) }));
  const r = await upstream(() => recurringOrders(q.wallet, q.status, q.page));
  const orders = r.time ?? [];
  return ok({ orders, page: r.page, totalPages: r.totalPages, tokens: await tokenNames(orders.flatMap((o) => [o.inputMint, o.outputMint])) });
});
