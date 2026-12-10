/**
 * The "db" upload driver (the one production uses on Cloudflare) against the real Postgres schema: bytes and content
 * type round-trip exactly, a missing name reads as null, a duplicate name is refused (an uploaded image is never
 * overwritten, since its URL is in on-chain metadata), and unsafe names never reach the database.
 */
import { existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("db upload store", async () => {
  const { db } = await import("@/lib/server/db");
  const { dbStore, storageConfigFromEnv } = await import("@/lib/server/storage");
  const names: string[] = [];
  const fresh = (ext: string) => { const n = `${randomBytes(16).toString("hex")}.${ext}`; names.push(n); return n; };
  afterAll(async () => { await db.upload.deleteMany({ where: { name: { in: names } } }); });

  it("round-trips the exact bytes, including a 2 MB image", async () => {
    const s = dbStore();
    const small = fresh("png");
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(500)]);
    await s.put(small, png, "image/png");
    expect(await s.get(small)).toEqual(png);

    const big = fresh("webp");
    const blob = randomBytes(2 * 1024 * 1024);
    await s.put(big, blob, "image/webp");
    const back = await s.get(big);
    expect(back?.length).toBe(blob.length);
    expect(back?.equals(blob)).toBe(true);

    const row = await db.upload.findUnique({ where: { name: big }, select: { contentType: true, size: true } });
    expect(row).toEqual({ contentType: "image/webp", size: blob.length });
  });

  it("returns null for a missing image", async () => {
    expect(await dbStore().get(`${"e".repeat(32)}.gif`)).toBeNull();
  });

  it("never overwrites an existing image", async () => {
    const s = dbStore();
    const n = fresh("gif");
    const first = Buffer.from("GIF89a-first");
    await s.put(n, first, "image/gif");
    await expect(s.put(n, Buffer.from("GIF89a-second"), "image/gif")).rejects.toThrow();
    expect(await s.get(n)).toEqual(first);
  });

  it("refuses unsafe names before touching the database", async () => {
    const s = dbStore();
    await expect(s.put("../evil.png", Buffer.from("x"), "image/png")).rejects.toThrow(/Invalid upload name/);
    await expect(s.get("x.svg")).rejects.toThrow(/Invalid upload name/);
  });

  it("is what STORAGE_DRIVER=db selects", () => {
    expect(storageConfigFromEnv({ STORAGE_DRIVER: "db" })).toEqual({ driver: "db" });
  });
});
