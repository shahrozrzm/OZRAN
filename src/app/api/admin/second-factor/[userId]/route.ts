import { clientIp, Errors, ok, route } from "@/lib/server/api";
import { assertSuperAdmin, requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { removeSecondFactor } from "@/lib/server/second-factor";

/** A Super Admin removes another administrator's second factor (lost phone and recovery codes). That person is told. */
export const DELETE = route<{ params: Promise<{ userId: string }> }>(async (req, { params }) => {
  const ctx = await requirePermission("admin.roles.manage");
  assertSuperAdmin(ctx, "remove a second factor");
  const { userId } = await params;
  if (userId === ctx.user.id) throw Errors.badRequest("Turn off your own second factor with a code");
  if (!(await removeSecondFactor(userId))) throw Errors.notFound("Second factor");
  await audit({ action: "admin.second_factor.removed_by_admin", category: "security", severity: "critical", actorId: ctx.user.id, targetType: "User", targetId: userId, ip: clientIp(req) });
  await notify(userId, "SECURITY_ALERT", { title: "notifications.secondFactorRemoved.title", body: "notifications.secondFactorRemoved.body", href: "/app/admin?tab=security" }, { always: true });
  return ok({ removed: true });
});
