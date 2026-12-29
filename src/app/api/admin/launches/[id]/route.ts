import { z } from "zod";
import { clientIp, Errors, ok, parseJson, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { zText } from "@/lib/server/validators";

/**
 * Hide a curve from the lists, show it again, or let the automatic migration try again. None of these touches the
 * chain, the funds or the rules of the curve: the scheduled job still checks the chain and its own network gates.
 */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requirePermission("admin.launches.manage");
  const { id } = await params;
  const b = await parseJson(req, z.object({ action: z.enum(["hide", "show", "retry"]), reason: zText(500).refine((s) => s.length >= 10, "Give a reason of at least 10 characters") }));
  const curve = await db.bondingCurve.findUnique({ where: { id }, select: { address: true, network: true, phase: true, hidden: true, migrationAttempts: true, lastMigrationError: true } });
  if (!curve) throw Errors.notFound("Curve");
  // Each update applies only from the state it is meant for, so two people pressing at once make one change.
  const { count } = b.action === "retry"
    ? await db.bondingCurve.updateMany({ where: { id, phase: { in: ["MIGRATION_FAILED", "MANUAL_INTERVENTION"] } }, data: { phase: "MIGRATION_FAILED", migrationAttempts: 0, nextMigrationAt: null } })
    : await db.bondingCurve.updateMany({ where: { id, hidden: b.action === "show" }, data: { hidden: b.action === "hide" } });
  if (!count) throw Errors.badRequest("Nothing to change: the curve is already in that state");
  await audit({
    action: `admin.launch.${b.action}`, category: "admin", severity: "warning", actorId: user.id, targetType: "BondingCurve", targetId: id, ip: clientIp(req),
    meta: { address: curve.address, network: curve.network, reason: b.reason, before: { phase: curve.phase, hidden: curve.hidden, attempts: curve.migrationAttempts, lastError: curve.lastMigrationError } },
  });
  return ok({ done: true });
});
