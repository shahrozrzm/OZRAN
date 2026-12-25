/**
 * Data retention deletes only expired rate-limit windows and old finished webhook deliveries, never pending ones; the daily
 * part removes old sign-in records and the IP addresses in old audit entries, and nothing newer than the stated limits.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;
vi.mock("server-only", () => ({}));

describe.skipIf(!url)("data retention", async () => {
  const { db } = await import("@/lib/server/db");
  const { runPrivacyRetention, runRetention } = await import("@/lib/server/retention");
  const { verifyAuditChain } = await import("@/lib/server/audit-chain");
  const tag = `ret${Date.now()}`;
  const now = new Date();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const user = await db.user.create({ data: {} });
  const ep = await db.webhookEndpoint.create({ data: { userId: user.id, url: "https://hooks.example.org/x", events: ["token.created"] } });
  afterAll(async () => {
    await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: tag } } });
    await db.loginEvent.deleteMany({ where: { identifier: { startsWith: tag } } });
    await db.walletSignature.deleteMany({ where: { nonce: { startsWith: tag } } });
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
      { endpointId: ep.id, eventId: `${tag}:c`, event: "token.created", payload: {}, status: "pending", createdAt: old, nextAttemptAt: new Date(now.getTime() + 3_600_000) }, // not due: the webhook test sends what is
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

  it("applies the time limits of the privacy policy, with a day's margin on each side", async () => {
    const DAY = 86_400_000;
    await db.loginEvent.createMany({ data: [
      { userId: user.id, method: "wallet", success: true, identifier: `${tag}:91`, ipAddress: "192.0.2.1", createdAt: ago(91 * DAY) },
      { method: "wallet", success: false, identifier: `${tag}:91f`, ipAddress: "192.0.2.1", createdAt: ago(91 * DAY) },
      { userId: user.id, method: "wallet", success: true, identifier: `${tag}:89`, ipAddress: "192.0.2.1", createdAt: ago(89 * DAY) },
    ] });
    await db.session.createMany({ data: [
      { tokenHash: `${tag}:61`, userId: user.id, method: "wallet", ipAddress: "192.0.2.1", expiresAt: ago(61 * DAY) },
      { tokenHash: `${tag}:59`, userId: user.id, method: "wallet", ipAddress: "192.0.2.1", expiresAt: ago(59 * DAY) },
      { tokenHash: `${tag}:live`, userId: user.id, method: "wallet", ipAddress: "192.0.2.1", expiresAt: new Date(now.getTime() + DAY) },
    ] });
    await db.walletSignature.createMany({ data: [
      { address: tag, nonce: `${tag}:old`, message: "m", purpose: "login", expiresAt: ago(2 * DAY) },
      { address: tag, nonce: `${tag}:new`, message: "m", purpose: "login", expiresAt: ago(DAY / 2) },
    ] });
    const entry = (days: number) => db.auditLog.create({ data: { action: "test.retention", category: "auth", actorId: user.id, ipAddress: "192.0.2.1", meta: { tag }, createdAt: ago(days * DAY) } });
    const oldEntry = await entry(91), newEntry = await entry(89);

    const r = await runPrivacyRetention(now);
    expect(r.logins).toBeGreaterThanOrEqual(2);
    expect(r.sessions).toBeGreaterThanOrEqual(1);
    expect(r.challenges).toBeGreaterThanOrEqual(1);
    expect(r.addresses).toBeGreaterThanOrEqual(1);
    expect((await db.loginEvent.findMany({ where: { identifier: { startsWith: tag } } })).map((e) => e.identifier)).toEqual([`${tag}:89`]);
    expect((await db.session.findMany({ where: { tokenHash: { startsWith: tag } } })).map((e) => e.tokenHash).sort()).toEqual([`${tag}:59`, `${tag}:live`]);
    expect((await db.walletSignature.findMany({ where: { nonce: { startsWith: tag } } })).map((e) => e.nonce)).toEqual([`${tag}:new`]);
    // The entry stays, only its IP address is gone, and the log's hash chain still holds.
    expect(await db.auditLog.findUniqueOrThrow({ where: { id: oldEntry.id } })).toMatchObject({ ipAddress: null, action: "test.retention", actorId: user.id, hash: oldEntry.hash });
    expect((await db.auditLog.findUniqueOrThrow({ where: { id: newEntry.id } })).ipAddress).toBe("192.0.2.1");
    expect(await verifyAuditChain()).toMatchObject({ ok: true });
  });
});
