import "server-only";
import { db } from "@/lib/server/db";
import { notify } from "@/lib/server/notify";

/**
 * Copy-bot notifications (stage A3): in-app, and web push / email where the user turned those on.
 * Trades follow the user's "transaction status" preference; a stopped bot is always announced.
 * Bodies are message keys rendered in the reader's language; numbers are formatted here (SOL with up to 4 decimals).
 */
const HREF = "/app/trade/copy";
const SKIP_SUMMARY_EVERY_MS = 60 * 60 * 1000;
const sol = (lamports: bigint) => (Number(lamports) / 1e9).toLocaleString("en-US", { maximumFractionDigits: 4 });

export async function notifyCopyTrade(userId: string, t: { side: string; mint: string; lamports: bigint; pnlLamports: bigint | null; network: string; ok: boolean }) {
  const key = !t.ok ? "copyTradeFailed" : t.side === "sell" ? "copyTradeSold" : "copyTradeBought";
  await notify(userId, "COPY_TRADE", {
    title: `notifications.${key}.title`, body: `notifications.${key}.body`, href: HREF,
    data: { tokenAddress: t.mint, sol: sol(t.lamports), pnl: t.pnlLamports == null ? "" : `${t.pnlLamports >= 0n ? "+" : ""}${sol(t.pnlLamports)}`, network: t.network },
  });
}

/** At most one "skipped N trades" summary per user per hour, so a busy leader cannot flood the user. */
export async function notifyCopySkips(userId: string, count: number, nowMs = Date.now()) {
  if (count <= 0) return;
  const recent = await db.notification.count({ where: { userId, type: "COPY_TRADE", title: "notifications.copyTradeSkipped.title", createdAt: { gte: new Date(nowMs - SKIP_SUMMARY_EVERY_MS) } } });
  if (recent > 0) return;
  await notify(userId, "COPY_TRADE", { title: "notifications.copyTradeSkipped.title", body: "notifications.copyTradeSkipped.body", href: HREF, data: { count } });
}

export async function notifyCopyStopped(userId: string, reason: string) {
  await notify(userId, "COPY_TRADE", { title: "notifications.copyStopped.title", body: "notifications.copyStopped.body", href: HREF, data: { reason } }, { always: true });
}

/** Take-profit / stop-loss reached: the owner set this threshold, so it is always sent. Opens the one-click sell. */
/** `sold`: the executor already sold (stage C self-exit); otherwise the owner is asked to sell. */
export async function notifyCopyExit(userId: string, e: { kind: "tp" | "sl"; mint: string; valueLamports: bigint; costLamports: bigint; pct: string; sold?: boolean }) {
  const key = e.sold ? (e.kind === "tp" ? "copyTakeProfitSold" : "copyStopLossSold") : e.kind === "tp" ? "copyTakeProfit" : "copyStopLoss";
  await notify(userId, "COPY_TRADE", {
    title: `notifications.${key}.title`, body: `notifications.${key}.body`, href: `${HREF}?sell=${e.mint}`,
    data: { tokenAddress: e.mint, value: sol(e.valueLamports), cost: sol(e.costLamports), pct: e.pct },
  }, { always: true });
}

