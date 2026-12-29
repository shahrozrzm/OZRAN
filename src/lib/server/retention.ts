import "server-only";
import { db } from "./db";
import { sweepDeletedAccounts } from "./account-deletion";
import { removeUnusedPictures, UNDO_DAYS } from "./takedown";

/**
 * Data retention for operational tables that would otherwise grow for ever, and time limits for personal data. Runs
 * with the monitor job; each statement touches a limited number of rows, so one run is short.
 *
 * In every run:
 * - RateLimitBucket: windows that ended more than 1 hour ago (one row per IP or account key and limiter).
 * - WebhookDelivery: finished deliveries (delivered or failed) older than 30 days. Pending ones are never deleted.
 * Once a day (the privacy policy states these limits, `site.legal.privacy.sections.retention`):
 * - LoginEvent: sign-ins, successful or not, older than 90 days (the checks for invited accounts look back that far).
 * - Session: 60 days after it expired, so at most 90 days after it was last used.
 * - WalletSignature: sign-in challenges a day after they expired.
 * - AuditLog: only the IP address, after 90 days. The entry itself is part of the hash chain and stays.
 * - TokenMetadata.removedContent and RemovedUpload.data: texts and pictures that staff removed, after 30 days.
 * - ErrorEvent: errors not seen again for 90 days.
 * - Upload: pictures that a deleted account uploaded and nothing public uses.
 *
 * Financial records (fee receipts, token creations) are never touched here.
 */
export const RETENTION = { rateLimitAfterMs: 3_600_000, webhookDeliveryDays: 30, batch: 5_000 } as const;
export const PRIVACY = { loginDays: 90, sessionAfterExpiryDays: 60, challengeAfterExpiryDays: 1, errorDays: 90, batch: 20_000 } as const;
const DAY = 86_400_000;

export async function runRetention(now = new Date()) {
  const rlCutoff = new Date(now.getTime() - RETENTION.rateLimitAfterMs);
  const whCutoff = new Date(now.getTime() - RETENTION.webhookDeliveryDays * DAY);
  const rateLimitBuckets = await db.$executeRaw`
    DELETE FROM "RateLimitBucket" WHERE "key" IN (
      SELECT "key" FROM "RateLimitBucket" WHERE "resetAt" < ${rlCutoff} LIMIT ${RETENTION.batch})`;
  const webhookDeliveries = await db.$executeRaw`
    DELETE FROM "WebhookDelivery" WHERE "id" IN (
      SELECT "id" FROM "WebhookDelivery" WHERE "status" IN ('delivered', 'failed') AND "createdAt" < ${whCutoff} LIMIT ${RETENTION.batch})`;
  return { rateLimitBuckets, webhookDeliveries };
}

/** The daily part runs in the monitor's 03:31 UTC slot (or any other monitor run in those five minutes). */
export const privacyDue = (now: Date) => now.getUTCHours() === 3 && now.getUTCMinutes() >= 30 && now.getUTCMinutes() < 35;

/** One statement: one round trip for the Worker. The audit log's own trigger allows clearing an IP address and nothing else. */
export async function runPrivacyRetention(now = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  const old = ago(PRIVACY.loginDays);
  const [r] = await db.$queryRaw<{ logins: number; sessions: number; challenges: number; addresses: number; errors: number; removed: number }[]>`
    WITH logins AS (DELETE FROM "LoginEvent" WHERE "id" IN (
        SELECT "id" FROM "LoginEvent" WHERE "success" IN (true, false) AND "createdAt" < ${old} LIMIT ${PRIVACY.batch}) RETURNING 1),
      sessions AS (DELETE FROM "Session" WHERE "id" IN (
        SELECT "id" FROM "Session" WHERE "expiresAt" < ${ago(PRIVACY.sessionAfterExpiryDays)} LIMIT ${PRIVACY.batch}) RETURNING 1),
      challenges AS (DELETE FROM "WalletSignature" WHERE "id" IN (
        SELECT "id" FROM "WalletSignature" WHERE "expiresAt" < ${ago(PRIVACY.challengeAfterExpiryDays)} LIMIT ${PRIVACY.batch}) RETURNING 1),
      addresses AS (UPDATE "AuditLog" SET "ipAddress" = NULL WHERE "id" IN (
        SELECT "id" FROM "AuditLog" WHERE "createdAt" < ${old} AND "ipAddress" IS NOT NULL LIMIT ${PRIVACY.batch}) RETURNING 1),
      errors AS (DELETE FROM "ErrorEvent" WHERE "id" IN (
        SELECT "id" FROM "ErrorEvent" WHERE "lastSeen" < ${ago(PRIVACY.errorDays)} LIMIT ${PRIVACY.batch}) RETURNING 1),
      texts AS (UPDATE "TokenMetadata" SET "removedContent" = NULL WHERE "removedAt" < ${ago(UNDO_DAYS)} AND "removedContent" IS NOT NULL RETURNING 1),
      pictures AS (UPDATE "RemovedUpload" SET "data" = NULL WHERE "removedAt" < ${ago(UNDO_DAYS)} AND "data" IS NOT NULL RETURNING 1)
    SELECT (SELECT count(*) FROM logins)::int AS logins, (SELECT count(*) FROM sessions)::int AS sessions,
      (SELECT count(*) FROM challenges)::int AS challenges, (SELECT count(*) FROM addresses)::int AS addresses, (SELECT count(*) FROM errors)::int AS errors,
      (SELECT count(*) FROM texts)::int + (SELECT count(*) FROM pictures)::int AS removed`;
  return { ...r, accounts: await sweepDeletedAccounts(), unusedPictures: await removeUnusedPictures() };
}
