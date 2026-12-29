import "server-only";
import { db } from "./db";

/**
 * What happens to an account's records when its owner deletes the account (DELETE /api/me).
 *
 * One list, so the code, the privacy policy and the tests say the same thing. tests/unit/account-deletion.test.ts
 * compares it with every relation to User (and every other `userId`) in prisma/schema.prisma: a new table cannot be
 * forgotten. Columns that only staff fill (createdById, reviewerId and the like, without a relation) stay as they are.
 */
type Column = readonly [table: string, column: string];

/** Removed, together with the rows below them (watchlist items, ticket messages, webhook deliveries, copy trades). */
export const REMOVED: readonly Column[] = [
  ["Session", "userId"], ["Account", "userId"], ["Wallet", "userId"], ["UserProfile", "userId"], ["UserSettings", "userId"],
  ["Notification", "userId"], ["PushSubscription", "userId"], ["Watchlist", "userId"], ["WatchedWallet", "userId"], ["PriceAlert", "userId"],
  ["CopyFollow", "userId"], ["CopyAutomation", "userId"], ["TradingHistory", "userId"], ["ApiKey", "userId"], ["WebhookEndpoint", "userId"],
  ["ReferralCode", "userId"], ["Referral", "referrerId"], ["Referral", "referredId"], ["SupportTicket", "userId"], ["AdminSecondFactor", "userId"],
];

/** Stays, because it describes something public or a payment, but no longer points to the account. */
export const DETACHED: readonly Column[] = [
  ["Token", "creatorId"], ["Transaction", "userId"], ["FeeReceipt", "userId"],
  ["VaultMember", "userId"], ["VaultTransaction", "proposerId"], ["VaultApproval", "userId"], ["ContentReport", "reporterId"],
];

/** Removed when it was only ever the account's own; the SQL condition says when it stays. */
export const REMOVED_IF_PRIVATE: readonly { column: Column; stays: string; keep: string }[] = [
  {
    column: ["Vault", "createdById"], stays: "a shared vault: a wallet of another account is one of its members",
    keep: `x."custody" <> 'WATCH_ONLY' AND EXISTS (SELECT 1 FROM "VaultMember" m JOIN "Wallet" w ON w."address" = m."address"
      WHERE m."vaultId" = x."id" AND w."userId" NOT IN (SELECT "id" FROM gone))`,
  },
  {
    column: ["Project", "ownerId"], stays: "a published project, or one with a sale or a token launch on the blockchain",
    keep: `x."status" IN ('APPROVED', 'SUSPENDED') OR EXISTS (SELECT 1 FROM "Launch" l WHERE l."projectId" = x."id" AND l."saleAccount" IS NOT NULL)
      OR EXISTS (SELECT 1 FROM "BondingCurve" c WHERE c."projectId" = x."id")`,
  },
];

/** Stays with the account row, which holds no name, email, wallet or sign-in after the deletion. */
export const KEPT: Readonly<Record<string, string>> = {
  "TokenCreation.userId": "record of a paid service; a token on the blockchain can point to its description",
  "LaunchParticipant.userId": "record of a payment into a public sale",
  "Contribution.userId": "record of a payment into a public sale",
  "Claim.userId": "record of tokens claimed from a public sale",
  "GovVote.userId": "a public vote with its signature, so that anyone can count again; one vote per account",
  "LoginEvent.userId": "checks against abuse; removed after 90 days (retention.ts)",
  "AuditLog.actorId": "security log that cannot be changed afterwards; its IP addresses are removed after 90 days (retention.ts)",
};

const inGone = ([, column]: Column, alias = "") => `${alias}"${column}" IN (SELECT "id" FROM gone)`;
// Each table is written once per statement: PostgreSQL does not define what two deletes of the same row do.
const tables = [...new Set(REMOVED.map(([table]) => table))];

/**
 * One statement, so it happens completely or not at all, and costs the Worker one round trip. The parts all see the
 * database as it was before the statement, so their order does not matter.
 */
const REMOVE_SQL = [
  `WITH gone("id") AS (SELECT unnest($1::text[]))`,
  // Sign-in challenges are stored under the wallet address, not the account.
  `challenges AS (DELETE FROM "WalletSignature" WHERE "address" IN (SELECT "address" FROM "Wallet" WHERE ${inGone(["Wallet", "userId"])}))`,
  ...tables.map((table, i) => `removed${i} AS (DELETE FROM "${table}" WHERE ${REMOVED.filter(([t]) => t === table).map((c) => inGone(c)).join(" OR ")})`),
  ...REMOVED_IF_PRIVATE.map(({ column, keep }, i) => `private${i} AS (DELETE FROM "${column[0]}" x WHERE ${inGone(column, "x.")} AND NOT (${keep}))`),
  ...DETACHED.map((c, i) => `detached${i} AS (UPDATE "${c[0]}" SET "${c[1]}" = NULL WHERE ${inGone(c)})`),
].join(",\n") + `
UPDATE "User" SET "status" = 'DELETED', "email" = NULL, "emailVerified" = NULL, "username" = NULL, "adminRoleId" = NULL,
  "lastLoginAt" = NULL, "updatedAt" = now() AT TIME ZONE 'UTC' WHERE "id" IN (SELECT "id" FROM gone)`;

/** Removes or detaches everything above for these accounts and leaves an anonymous row. Returns how many accounts it closed. */
export function removeAccountData(ids: string[]): Promise<number> {
  return db.$executeRawUnsafe(REMOVE_SQL, ids);
}

const LEFTOVERS_SQL = `SELECT u."id" FROM "User" u WHERE u."status" = 'DELETED' AND (${
  REMOVED.map(([table, column]) => `EXISTS (SELECT 1 FROM "${table}" x WHERE x."${column}" = u."id")`).join("\n  OR ")}) LIMIT $1::int`;

/**
 * Accounts closed before 2026-12-25 kept their settings, price alerts, push devices, tickets and copy settings, and a
 * job that was running during a deletion can add a row afterwards. Called once a day by the monitor job.
 */
export async function sweepDeletedAccounts(limit = 20): Promise<number> {
  const rows = await db.$queryRawUnsafe<{ id: string }[]>(LEFTOVERS_SQL, limit);
  return rows.length ? removeAccountData(rows.map((r) => r.id)) : 0;
}
