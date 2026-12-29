import { z } from "zod";
import { clientIp, ok, parseJson, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { decideReport } from "@/lib/server/content-reports";
import { zText } from "@/lib/server/validators";

/** Decide a report: remove the content, find no breach, or put removed content back within 30 days. Nothing here touches the chain. */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requirePermission("admin.projects.moderate");
  const { id } = await params;
  const b = await parseJson(req, z.object({ action: z.enum(["remove", "reject", "restore"]), note: zText(500).refine((s) => s.length >= 10, "Give a reason of at least 10 characters") }));
  return ok(await decideReport(id, b.action, { id: user.id, ip: clientIp(req) }, b.note));
});
