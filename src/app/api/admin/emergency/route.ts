import { z } from "zod";
import { ok, parseJson, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { emergencyState, setSwitch, SWITCHES } from "@/lib/ops/emergency";
import { raiseAlert } from "@/lib/ops/alerts";

export const GET = route(async () => {
  await requirePermission("admin.access");
  return ok({ state: await emergencyState(true) });
});

/** Turn one emergency switch on or off. A reason is required to turn one on. Critical audit entry + alert. */
export const PUT = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const b = await parseJson(req, z.object({ switch: z.enum(SWITCHES), paused: z.boolean(), reason: z.string().trim().max(300).optional() })
    .refine((x) => !x.paused || (x.reason && x.reason.length >= 5), { message: "A reason (at least 5 characters) is required", path: ["reason"] }));
  const state = await setSwitch(b.switch, b.paused, user.id, b.reason);
  await audit({ action: b.paused ? "admin.emergency.paused" : "admin.emergency.resumed", category: "security", severity: "critical", actorId: user.id, targetType: "EmergencySwitch", targetId: b.switch, meta: { reason: b.reason ?? null } });
  await raiseAlert({ fingerprint: `emergency:${b.switch}:${b.paused ? "on" : "off"}:${Date.now()}`, severity: b.paused ? "critical" : "warning", category: "emergency", title: `Emergency switch ${b.switch} turned ${b.paused ? "ON" : "OFF"}`, detail: b.reason }).catch((e: Error) => console.error("[emergency] switch saved and audit-logged, but the alert failed", b.switch, e.message));
  return ok({ state });
});
