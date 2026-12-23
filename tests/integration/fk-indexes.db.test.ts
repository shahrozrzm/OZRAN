/**
 * PostgreSQL does not index foreign keys by itself. Without an index, deleting a parent row (a user, a project) and
 * listing its children read the whole child table. Every foreign key must be the first column of some index.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("foreign keys", () => {
  afterAll(async () => { const { db } = await import("@/lib/server/db"); await db.$disconnect(); });

  it("each has an index that starts with its column", async () => {
    const { db } = await import("@/lib/server/db");
    const keys = await db.$queryRaw<{ name: string; indexed: boolean }[]>`
      SELECT c.conrelid::regclass::text || '.' || a.attname AS name,
             EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]) AS indexed
      FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`;
    expect(keys.length).toBeGreaterThan(40);
    expect(keys.filter((k) => !k.indexed).map((k) => k.name)).toEqual([]);
  });
});
