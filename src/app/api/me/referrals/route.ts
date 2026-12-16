import { ok, route, serialize } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { referralSummary } from "@/lib/server/referrals";

/** The caller's referral code and how many accounts signed up with it (counts and dates only). */
export const GET = route(async () => {
  const { user } = await requireUser();
  return ok(serialize(await referralSummary(user.id)));
});
