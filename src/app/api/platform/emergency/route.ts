import { ok, route } from "@/lib/server/api";
import { emergencyState, SWITCHES } from "@/lib/ops/emergency";

/** Public: which actions are temporarily paused by the operators (so the UI can explain it before the user tries). */
export const GET = route(async () => {
  const s = await emergencyState();
  return ok({ paused: Object.fromEntries(SWITCHES.map((k) => [k, s[k].paused])), reasons: Object.fromEntries(SWITCHES.filter((k) => s[k].paused).map((k) => [k, s[k].reason ?? null])) });
});
