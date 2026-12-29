import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";

/**
 * Runs `fn` only if no other holder has the lease `name`; returns `{ busy: true }` otherwise. The lease expires after
 * `ttlMs` so a crashed holder cannot block the job for ever; `fn` should finish well within it.
 */
export async function withLease<T>(name: string, ttlMs: number, fn: () => Promise<T>): Promise<{ busy: true } | { busy: false; value: T }> {
  // Always the real clock: a caller's "now" may have been taken long before (one run over several networks).
  const nowMs = Date.now();
  const holder = randomUUID();
  const expiresAt = new Date(nowMs + ttlMs);
  const got = await db.jobLease.create({ data: { name, holder, expiresAt } }).then(() => true).catch(async (e: { code?: string }) => {
    if (e.code !== "P2002") throw e;
    // Taken: steal it only if it expired. The conditional update makes two stealers race safely (one row matches).
    const r = await db.jobLease.updateMany({ where: { name, expiresAt: { lt: new Date(nowMs) } }, data: { holder, expiresAt } });
    return r.count === 1;
  });
  if (!got) return { busy: true };
  try {
    return { busy: false, value: await fn() };
  } finally {
    await db.jobLease.deleteMany({ where: { name, holder } });
  }
}
