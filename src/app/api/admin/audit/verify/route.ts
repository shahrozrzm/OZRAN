import { ok, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { verifyAuditChain } from "@/lib/server/audit-chain";

/** Verifies the tamper-evident audit log chain. */
export const GET = route(async () => {
  const { user } = await requirePermission("admin.audit.view");
  await enforceRateLimit(`audit-verify:${user.id}`, 10, 60_000);
  return ok(await verifyAuditChain());
});
