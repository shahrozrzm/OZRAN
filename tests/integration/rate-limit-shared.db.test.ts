/**
 * The shared rate-limit store (RateLimitBucket) against the real Postgres schema: instances share one window, the
 * upsert is atomic under concurrency, windows roll over, and high-volume read prefixes never touch the database.
 * "Another instance" is simulated by clearing the in-memory stage between calls.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("shared rate limit", async () => {
  const { db } = await import("@/lib/server/db");
  const rl = await import("@/lib/server/rate-limit");
  const tag = `t${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const before = process.env.RATE_LIMIT_STORE;
  beforeAll(() => { process.env.RATE_LIMIT_STORE = "db"; });
  afterAll(async () => {
    process.env.RATE_LIMIT_STORE = before;
    rl.__resetRateLimits();
    await db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "key" LIKE ${"%" + tag + "%"}`;
  });

  const status = async (p: Promise<unknown>) => p.then(() => 200, (e: { status?: number }) => e.status ?? 500);

  it("enforces one limit across instances", async () => {
    const key = `verify:${tag}`;
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) {
      rl.__resetRateLimits(); // each request lands on a fresh instance: the local stage alone would allow all five
      seen.push(await status(rl.enforceRateLimit(key, 3, 60_000)));
    }
    expect(seen).toEqual([200, 200, 200, 429, 429]);
  });

  it("counts atomically under concurrent requests", async () => {
    const key = `swap:${tag}`;
    const results = await Promise.all(Array.from({ length: 20 }, () => rl.sharedRateLimit(key, 10, 60_000)));
    expect(results.every((r) => r !== null)).toBe(true);
    expect(results.filter((r) => r!.allowed)).toHaveLength(10);
    expect(results.filter((r) => !r!.allowed)).toHaveLength(10);
    expect(results.find((r) => !r!.allowed)!.retryAfter).toBeGreaterThanOrEqual(1);
  });

  it("starts a new window after the old one ends", async () => {
    const key = `upload:${tag}`;
    expect((await rl.sharedRateLimit(key, 1, 400))!.allowed).toBe(true);
    expect((await rl.sharedRateLimit(key, 1, 400))!.allowed).toBe(false);
    await new Promise((r) => setTimeout(r, 600));
    expect((await rl.sharedRateLimit(key, 1, 400))!.allowed).toBe(true);
  });

  it("keeps high-volume read prefixes in memory only", async () => {
    for (const p of rl.LOCAL_ONLY) await rl.enforceRateLimit(`${p}:${tag}`, 100, 60_000);
    const rows = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "RateLimitBucket" WHERE "key" LIKE ${"%:" + tag} AND split_part("key", ':', 1) = ANY(${[...rl.LOCAL_ONLY]})`;
    expect(Number(rows[0].n)).toBe(0);
  });

  it("is off in tests unless asked for", async () => {
    process.env.RATE_LIMIT_STORE = "";
    try {
      const key = `errors:${tag}`;
      for (let i = 0; i < 3; i++) { rl.__resetRateLimits(); await rl.enforceRateLimit(key, 1, 60_000); }
      const rows = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "RateLimitBucket" WHERE "key" = ${key}`;
      expect(Number(rows[0].n)).toBe(0);
    } finally { process.env.RATE_LIMIT_STORE = "db"; }
  });
});
