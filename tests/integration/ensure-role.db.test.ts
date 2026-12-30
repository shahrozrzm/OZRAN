/** Needs DATABASE_URL. Two requests that both find an administrator role missing must end with one role, not an error. */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;
process.env.SESSION_SECRET ??= "test-only-not-a-real-secret-0123456789abcdef";
vi.mock("server-only", () => ({}));

describe.skipIf(!url)("administrator roles made at the same instant", async () => {
  const { db } = await import("@/lib/server/db");
  const { ensureRole } = await import("@/lib/server/session");
  const names = Array.from({ length: 5 }, (_, i) => `race-${Date.now()}-${i}`);
  afterAll(() => db.adminRole.deleteMany({ where: { name: { in: names } } }));

  it("end as one role that everybody gets", async () => {
    for (const name of names) {
      const roles = await Promise.all(Array.from({ length: 6 }, () => ensureRole(name)));
      expect(new Set(roles.map((r) => r.id)).size).toBe(1);
    }
  });
});
