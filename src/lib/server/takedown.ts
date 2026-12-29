import "server-only";
import { db } from "./db";
import { UPLOAD_TYPES, uploadStore } from "./storage";

/** A removal can be undone for this long; then the daily job deletes what was kept (retention.ts). The privacy policy says so. */
export const UNDO_DAYS = 30;

const HOSTED = /\/api\/uploads\/([a-f0-9]{32}\.(?:png|jpg|webp|gif))$/;
/** The names of the pictures OZRAN itself stores, among any picture addresses. */
export const hostedNames = (urls: Iterable<string | null | undefined>) =>
  [...new Set([...urls].flatMap((u) => HOSTED.exec(u ?? "")?.[1] ?? []))];

/**
 * Takes pictures offline: their addresses answer "not found" everywhere they are used. The bytes move to RemovedUpload,
 * where nothing serves them. Calling it again for the same names changes nothing. Returns how many went offline.
 */
export async function takeDownPictures(names: string[], byId: string): Promise<number> {
  if (!names.length) return 0;
  const store = uploadStore();
  if (store.driver === "db") {
    // Inside the database: carrying up to 2 MB per picture through the Worker would take more CPU time than a request may use.
    return db.$executeRaw`
      WITH gone AS (DELETE FROM "Upload" WHERE "name" = ANY(${names}::text[]) RETURNING "name", "contentType", "data")
      INSERT INTO "RemovedUpload" ("name", "contentType", "data", "removedById", "removedAt")
      SELECT "name", "contentType", "data", ${byId}, now() AT TIME ZONE 'UTC' FROM gone
      ON CONFLICT ("name") DO UPDATE SET "data" = EXCLUDED."data", "removedById" = EXCLUDED."removedById", "removedAt" = EXCLUDED."removedAt"`;
  }
  let n = 0;
  for (const name of names) {
    const bytes = await store.get(name);
    if (!bytes) continue;
    const row = { contentType: UPLOAD_TYPES[name.split(".")[1]], data: new Uint8Array(bytes), removedById: byId, removedAt: new Date() };
    await db.removedUpload.upsert({ where: { name }, create: { name, ...row }, update: row }); // kept first, then deleted
    await store.remove(name);
    n++;
  }
  return n;
}

/** Undoes takeDownPictures for the pictures whose bytes are still kept. Returns how many are back. */
export async function putBackPictures(names: string[]): Promise<number> {
  if (!names.length) return 0;
  const store = uploadStore();
  if (store.driver === "db") {
    return db.$executeRaw`
      WITH back AS (DELETE FROM "RemovedUpload" WHERE "name" = ANY(${names}::text[]) AND "data" IS NOT NULL RETURNING "name", "contentType", "data")
      INSERT INTO "Upload" ("name", "contentType", "size", "data", "createdAt")
      SELECT "name", "contentType", octet_length("data"), "data", now() AT TIME ZONE 'UTC' FROM back
      ON CONFLICT ("name") DO NOTHING`;
  }
  const rows = await db.removedUpload.findMany({ where: { name: { in: names }, data: { not: null } } });
  for (const r of rows) {
    await store.put(r.name, Buffer.from(r.data!), r.contentType);
    await db.removedUpload.delete({ where: { name: r.name } });
  }
  return rows.length;
}

/**
 * Deletes pictures that a deleted account uploaded and that nothing uses any more (a token's or a published project's
 * picture stays with it). The upload is known from the audit log. The name stays in RemovedUpload, without the picture,
 * so the next run does not look at it again. Called once a day.
 */
export async function removeUnusedPictures(limit = 20): Promise<number> {
  const rows = await db.$queryRaw<{ name: string }[]>`
    SELECT DISTINCT p."name" FROM (
      SELECT a."meta"->>'name' AS "name" FROM "AuditLog" a JOIN "User" u ON u."id" = a."actorId"
      WHERE a."action" = 'upload.image' AND u."status" = 'DELETED') p
    WHERE p."name" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "RemovedUpload" r WHERE r."name" = p."name")
      AND NOT EXISTS (SELECT 1 FROM "TokenMetadata" m WHERE strpos(concat_ws(' ', m."image", m."banner"), p."name") > 0)
      AND NOT EXISTS (SELECT 1 FROM "Project" j WHERE strpos(concat_ws(' ', j."logoUrl", j."bannerUrl"), p."name") > 0)
      AND NOT EXISTS (SELECT 1 FROM "BondingCurve" c WHERE strpos(c."imageUrl", p."name") > 0)
      AND NOT EXISTS (SELECT 1 FROM "UserProfile" f WHERE strpos(f."avatarUrl", p."name") > 0)
    LIMIT ${limit}`;
  const names = hostedNames(rows.map((r) => `/api/uploads/${r.name}`)); // only names of the known form
  const store = uploadStore();
  for (const name of names) await store.remove(name);
  if (names.length) await db.removedUpload.createMany({ data: names.map((name) => ({ name, contentType: UPLOAD_TYPES[name.split(".")[1]] })), skipDuplicates: true });
  return names.length;
}
