import "server-only";
import { db } from "@/lib/server/db";
import { notify } from "@/lib/server/notify";
import { getTokensByIds } from "@/lib/market";
import { isTriggered } from "./rules";

const MAX_ALERTS_PER_RUN = 1000;

/**
 * Compare active alerts with live provider prices (never client-supplied values) and fire the ones that crossed.
 * Each alert fires once: it is deactivated with a conditional update, so concurrent runs cannot double-notify.
 */
export async function checkPriceAlerts(opts: { userId?: string } = {}) {
  const alerts = await db.priceAlert.findMany({
    where: { active: true, ...(opts.userId ? { userId: opts.userId } : {}) },
    orderBy: { createdAt: "asc" },
    take: MAX_ALERTS_PER_RUN,
  });
  if (!alerts.length) return { checked: 0, fired: 0 };
  const ids = [...new Set(alerts.map((a) => a.assetId))];
  const prices = new Map<string, number | null>();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const tokens = await getTokensByIds(batch).catch(() => []);
    for (const t of tokens) prices.set(t.id, t.priceUsd);
  }
  let fired = 0;
  for (const a of alerts) {
    const price = prices.get(a.assetId);
    if (!isTriggered(a.direction, a.targetUsd, price)) continue;
    const r = await db.priceAlert.updateMany({ where: { id: a.id, active: true }, data: { active: false, triggeredAt: new Date(), firedPrice: price! } });
    if (!r.count) continue;
    fired++;
    await notify(a.userId, "PRICE_ALERT", {
      title: "notifications.priceAlert.title",
      body: a.direction === "above" ? "notifications.priceAlert.bodyAbove" : "notifications.priceAlert.bodyBelow",
      data: { symbol: a.symbol, target: usd(a.targetUsd), price: usd(price!) },
      href: `/app/market/${encodeURIComponent(a.assetId)}`,
    });
  }
  return { checked: alerts.length, fired };
}

const lastUserCheck = new Map<string, number>();
/** Throttled per-user check, run when the user's app polls notifications (alerts feel live while the app is open). */
export async function checkPriceAlertsForUser(userId: string, everyMs = 60_000) {
  const now = Date.now();
  if (now - (lastUserCheck.get(userId) ?? 0) < everyMs) return;
  lastUserCheck.set(userId, now);
  if (lastUserCheck.size > 5000) lastUserCheck.clear();
  try { await checkPriceAlerts({ userId }); } catch (e) { console.error("[alerts] user check failed", (e as Error).message); }
}

/** Plain USD string (interpolated into translated text as-is, so it is not re-rounded). */
function usd(n: number) {
  return "$" + (n >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : n.toPrecision(4).replace(/0+$/, ""));
}
