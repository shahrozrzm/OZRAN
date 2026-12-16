/** Data retention deletes only expired rate-limit windows and old finished webhook deliveries, never pending ones. */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;
vi.mock("server-only", () => ({}));

describe.skipIf(!url)("data retention", async () => {
  const { db } = await import("@/lib/server/db");
  const { runRetention } = await import("@/lib/server/retention");
  const tag = `ret${Date.now()}`;
  const now = new Date();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const user = await db.user.create({ data: {} });
  const ep = await db.webhookEndpoint.create({ data: { userId: user.id, url: "https://hooks.example.org/x", events: ["token.created"] } });
  afterAll(async () => {
    await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: tag } } });
    await db.user.delete({ where: { id: user.id } }).catch(() => {});
  });

  it("removes old rows and keeps current, pending and recent ones", async () => {
    await db.rateLimitBucket.createMany({ data: [
      { key: `${tag}:old`, count: 3, resetAt: ago(2 * 3_600_000) },
      { key: `${tag}:recent`, count: 3, resetAt: ago(10 * 60_000) },
      { key: `${tag}:live`, count: 1, resetAt: new Date(now.getTime() + 60_000) },
    ] });
    const old = ago(31 * 86_400_000);
    await db.webhookDelivery.createMany({ data: [
      { endpointId: ep.id, eventId: `${tag}:a`, event: "token.created", payload: {}, status: "delivered", createdAt: old },
      { endpointId: ep.id, eventId: `${tag}:b`, event: "token.created", payload: {}, status: "failed", createdAt: old },
      { endpointId: ep.id, eventId: `${tag}:c`, event: "token.created", payload: {}, status: "pending", createdAt: old },
      { endpointId: ep.id, eventId: `${tag}:d`, event: "token.created", payload: {}, status: "delivered", createdAt: ago(86_400_000) },
    ] });

    const r = await runRetention(now);
    expect(r.rateLimitBuckets).toBeGreaterThanOrEqual(1);
    expect(r.webhookDeliveries).toBeGreaterThanOrEqual(2);
    const keys = (await db.rateLimitBucket.findMany({ where: { key: { startsWith: tag } } })).map((b) => b.key).sort();
    expect(keys).toEqual([`${tag}:live`, `${tag}:recent`]);
    const left = (await db.webhookDelivery.findMany({ where: { endpointId: ep.id } })).map((d) => d.eventId).sort();
    expect(left).toEqual([`${tag}:c`, `${tag}:d`]);
  });
});
