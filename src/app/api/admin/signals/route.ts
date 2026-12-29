import { ok, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { referralSignals, signUpSignals } from "@/lib/server/abuse-signals";

/** Patterns that may mean abuse, for a person to look at. Nothing is blocked or marked because of them. */
export const GET = route(async () => {
  await requirePermission("admin.users.view");
  const [referrals, signUps] = await Promise.all([referralSignals(), signUpSignals()]);
  return ok({ referrals, signUps });
});
