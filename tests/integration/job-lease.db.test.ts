import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("job lease", async () => {
  const { db } = await import("@/lib/server/db");
  const { withLease } = await import("@/lib/server/lease");
  const name = `test-${Date.now()}`;
  afterAll(async () => { await db.jobLease.deleteMany({ where: { name: { startsWith: "test-" } } }); });

  it("lets only one of two concurrent runs in, and frees the lease afterwards", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const first = withLease(name, 60_000, async () => { await gate; return "first"; });
    while ((await db.jobLease.count({ where: { name } })) === 0) await new Promise((r) => setTimeout(r, 20));
    expect(await withLease(name, 60_000, async () => "second")).toEqual({ busy: true });
    release();
    expect(await first).toEqual({ busy: false, value: "first" });
    expect(await db.jobLease.count({ where: { name } })).toBe(0);
    expect(await withLease(name, 60_000, async () => "third")).toEqual({ busy: false, value: "third" });
  });

  it("frees the lease when the run throws", async () => {
    await expect(withLease(name, 60_000, async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await db.jobLease.count({ where: { name } })).toBe(0);
  });

  it("takes over an expired lease, never a live one", async () => {
    await db.jobLease.create({ data: { name, holder: "crashed", expiresAt: new Date(Date.now() - 1000) } });
    expect(await withLease(name, 60_000, async () => "took over")).toEqual({ busy: false, value: "took over" });
    await db.jobLease.create({ data: { name, holder: "alive", expiresAt: new Date(Date.now() + 60_000) } });
    expect(await withLease(name, 60_000, async () => "x")).toEqual({ busy: true });
    expect((await db.jobLease.findUnique({ where: { name } }))?.holder).toBe("alive");
  });
});
