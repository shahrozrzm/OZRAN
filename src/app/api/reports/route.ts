import { z } from "zod";
import { clientIp, ok, parseJson, route } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { getSession } from "@/lib/server/session";
import { inBackground } from "@/lib/server/background";
import { saveReport, tellStaffOfReport } from "@/lib/server/content-reports";
import { zNetwork, zText } from "@/lib/server/validators";
import { assertNoSecret } from "@/lib/support/tickets";
import { REPORT_REASONS, REPORT_TARGETS } from "@/lib/content-reports";

/**
 * Report a listed project, a launch or a token made here. No account is needed; a signed-in reporter hears what was
 * decided. The answer is the same whether or not the report added anything, so it says nothing about other reports.
 */
export const POST = route(async (req) => {
  await enforceRateLimit(`report:${clientIp(req)}`, 5, 3_600_000);
  const b = await parseJson(req, z.object({ type: z.enum(REPORT_TARGETS), id: z.string().trim().min(1).max(120), network: zNetwork.default("mainnet"), reason: z.enum(REPORT_REASONS), details: zText(1000).optional() }));
  if (b.details) assertNoSecret(b.details);
  const ctx = await getSession();
  const saved = await saveReport({ type: b.type, ref: b.id, network: b.network, reason: b.reason, details: b.details || null, reporterId: ctx?.user.id ?? null });
  if (saved) inBackground("report", tellStaffOfReport({ ...saved, reason: b.reason }));
  return ok({ received: true }, { status: 201 });
});
