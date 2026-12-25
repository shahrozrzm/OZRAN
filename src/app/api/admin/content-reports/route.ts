import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { reportQueue } from "@/lib/server/content-reports";
import { REPORT_STATUSES } from "@/lib/content-reports";

export const GET = route(async (req) => {
  await requirePermission("admin.projects.view");
  const q = parseQuery(req, z.object({ status: z.enum(REPORT_STATUSES).default("open"), page: z.coerce.number().int().min(1).max(1000).default(1) }));
  return ok(serialize(await reportQueue(q.status, q.page)));
});
