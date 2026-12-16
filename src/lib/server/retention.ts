import "server-only";
import { db } from "./db";

/**
 * Data retention for operational tables that would otherwise grow for ever. Runs with the monitor job (every 5 min);
 * each statement deletes at most BATCH rows so one run is short and never locks a table for long.
 *
 * - RateLimitBucket: windows that ended more than 1 hour ago (one row per IP or account key and limiter).
 * - WebhookDelivery: finished deliveries (delivered or failed) older than 30 days. Pending ones are never deleted.
 *
 * Financial and audit records (fee receipts, token creations, AuditLog) are never touched here.
 */
export const RETENTION = { rateLimitAfterMs: 3_600_000, webhookDeliveryDays: 30, batch: 5_000 } as const;

export async function runRetention(now = new Date()) {
  const rlCutoff = new Date(now.getTime() - RETENTION.rateLimitAfterMs);
  const whCutoff = new Date(now.getTime() - RETENTION.webhookDeliveryDays * 86_400_000);
  const rateLimitBuckets = await db.$executeRaw`
    DELETE FROM "RateLimitBucket" WHERE "key" IN (
      SELECT "key" FROM "RateLimitBucket" WHERE "resetAt" < ${rlCutoff} LIMIT ${RETENTION.batch})`;
  const webhookDeliveries = await db.$executeRaw`
    DELETE FROM "WebhookDelivery" WHERE "id" IN (
      SELECT "id" FROM "WebhookDelivery" WHERE "status" IN ('delivered', 'failed') AND "createdAt" < ${whCutoff} LIMIT ${RETENTION.batch})`;
  return { rateLimitBuckets, webhookDeliveries };
}
