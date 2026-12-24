import { z } from "zod";
import { ok, parseJson, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { onceMore } from "@/lib/server/db-errors";
import { requireUser } from "@/lib/server/session";
import { locales } from "@/i18n/routing";

const Body = z.object({
  locale: z.enum(locales),
  theme: z.enum(["dark", "light", "system"]),
  density: z.enum(["comfortable", "compact"]),
  reduceMotion: z.boolean(),
  defaultNetwork: z.enum(["devnet", "mainnet"]),
  defaultSlippageBps: z.number().int().min(1).max(5000),
  priorityFee: z.string().regex(/^(auto|low|medium|high|custom:\d{1,10})$/),
  confirmTransactions: z.boolean(),
  notifyPriceAlerts: z.boolean(),
  notifyWalletActivity: z.boolean(),
  notifyProjectUpdates: z.boolean(),
  notifyLaunchpad: z.boolean(),
  notifyTxStatus: z.boolean(),
  notifySecurity: z.boolean(),
  emailNotifications: z.boolean(),
}).partial();

export const GET = route(async () => {
  const { user } = await requireUser();
  const settings = await onceMore(() => db.userSettings.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id } }));
  return ok({ settings });
});

export const PATCH = route(async (req) => {
  const { user } = await requireUser();
  const data = await parseJson(req, Body);
  const settings = await onceMore(() => db.userSettings.upsert({ where: { userId: user.id }, update: data, create: { userId: user.id, ...data } }));
  return ok({ settings });
});
