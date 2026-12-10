import "server-only";
import type { CopyAutomation } from "@/generated/prisma/client";
import { db } from "@/lib/server/db";
import { RISK_DEFAULTS, failureStreak } from "./risk";

const since = (a: CopyAutomation) => a.enabledAt ?? a.updatedAt;

/** Failed trades in a row since the automation was last turned on (turning it on again is the user's explicit reset). */
export async function currentFailureStreak(a: CopyAutomation): Promise<number> {
  const rows = await db.copyExecution.findMany({
    where: { automationId: a.id, status: { in: ["SENT", "CONFIRMED", "FAILED"] }, createdAt: { gte: since(a) } },
    orderBy: { createdAt: "desc" }, take: RISK_DEFAULTS.maxConsecutiveFailures, select: { status: true },
  });
  return failureStreak(rows.map((r) => r.status));
}

/** Realised P&L of vault sells in the last 24 h (and since the automation was last turned on). Sent sells count too. */
export async function realisedPnl24h(a: CopyAutomation, nowMs: number): Promise<bigint> {
  const from = new Date(Math.max(nowMs - 24 * 60 * 60 * 1000, since(a).getTime()));
  const agg = await db.copyExecution.aggregate({
    _sum: { pnlLamports: true },
    where: { automationId: a.id, side: "sell", status: { in: ["SENT", "CONFIRMED"] }, createdAt: { gte: from } },
  });
  return agg._sum.pnlLamports ?? 0n;
}

export const FAILURE_STOP = `${RISK_DEFAULTS.maxConsecutiveFailures} failed trades in a row`;
