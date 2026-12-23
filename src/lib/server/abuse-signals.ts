import "server-only";
import { db } from "./db";

const DAYS = 90;
/** Fewer than this is a household or a pair of friends. */
export const MIN_SHARED = 3;

/**
 * Referrers whose invited accounts signed in from the referrer's own network address, or from one shared by several of
 * them. A shared address is common (families, offices, mobile networks), so this is a reason to look, not a verdict.
 * Addresses themselves are not returned.
 */
export async function referralSignals() {
  const rows = await db.$queryRaw<{ userId: string; username: string | null; status: string; total: bigint; sameAsReferrer: bigint; largestGroup: bigint }[]>`
    WITH r AS (SELECT "referrerId", "referredId" FROM "Referral" WHERE "createdAt" > now() - ${DAYS} * interval '1 day'),
    ips AS (SELECT DISTINCT r."referrerId", r."referredId", e."ipAddress" AS ip FROM r JOIN "LoginEvent" e ON e."userId" = r."referredId" AND e.success AND e."ipAddress" IS NOT NULL),
    own AS (SELECT DISTINCT e."userId", e."ipAddress" AS ip FROM "LoginEvent" e WHERE e.success AND e."ipAddress" IS NOT NULL AND e."userId" IN (SELECT "referrerId" FROM r)),
    same AS (SELECT i."referrerId", count(DISTINCT i."referredId") AS n FROM ips i JOIN own o ON o."userId" = i."referrerId" AND o.ip = i.ip GROUP BY 1),
    grp AS (SELECT "referrerId", max(n) AS n FROM (SELECT "referrerId", ip, count(DISTINCT "referredId") AS n FROM ips GROUP BY 1, 2) g GROUP BY 1),
    tot AS (SELECT "referrerId", count(*) AS n FROM r GROUP BY 1)
    SELECT u.id AS "userId", u.username, u.status::text AS status, tot.n AS total, coalesce(same.n, 0) AS "sameAsReferrer", coalesce(grp.n, 0) AS "largestGroup"
    FROM tot JOIN "User" u ON u.id = tot."referrerId" LEFT JOIN same ON same."referrerId" = tot."referrerId" LEFT JOIN grp ON grp."referrerId" = tot."referrerId"
    WHERE coalesce(same.n, 0) >= ${MIN_SHARED} OR coalesce(grp.n, 0) >= ${MIN_SHARED}
    ORDER BY greatest(coalesce(same.n, 0), coalesce(grp.n, 0)) DESC LIMIT 50`;
  return rows.map((r) => ({ ...r, total: Number(r.total), sameAsReferrer: Number(r.sameAsReferrer), largestGroup: Number(r.largestGroup) }));
}

/** Groups of accounts created in the last 30 days that first signed in from one network address. */
export async function signUpSignals(min = 5) {
  const rows = await db.$queryRaw<{ accounts: bigint; first: Date; last: Date; userIds: string[] }[]>`
    SELECT count(*) AS accounts, min(f.at) AS first, max(f.at) AS last, (array_agg(f."userId" ORDER BY f.at DESC))[1:5] AS "userIds"
    FROM (SELECT DISTINCT ON (e."userId") e."userId", e."ipAddress" AS ip, e."createdAt" AS at FROM "LoginEvent" e JOIN "User" u ON u.id = e."userId"
          WHERE e.success AND e."ipAddress" IS NOT NULL AND u."createdAt" > now() - interval '30 days' ORDER BY e."userId", e."createdAt") f
    GROUP BY f.ip HAVING count(*) >= ${min} ORDER BY 1 DESC LIMIT 20`;
  return rows.map((r) => ({ accounts: Number(r.accounts), first: r.first.toISOString(), last: r.last.toISOString(), userIds: r.userIds }));
}
