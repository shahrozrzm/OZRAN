/**
 * Monitoring and audit-log integrity against a real Postgres: alert dedupe/reopen, the append-only guard,
 * the hash chain and the emergency switch round trip. Nothing is notified (no channel env in tests).
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.RESEND_API_KEY;

describe.skipIf(!url)("ops: alerts, audit chain, emergency switches", async () => {
  const { db } = await import("@/lib/server/db");
  const { raiseAlert, clearAlert } = await import("@/lib/ops/alerts");
  const { audit } = await import("@/lib/server/audit");
  const { verifyAuditChain } = await import("@/lib/server/audit-chain");
  const em = await import("@/lib/ops/emergency");
  const fp = `test:${Date.now()}:${Math.random()}`;
  const user = await db.user.create({ data: {} });
  const before = await db.systemSetting.findUnique({ where: { key: "emergency" } });
  afterAll(async () => {
    await db.opsAlert.deleteMany({ where: { fingerprint: fp } });
    if (before) await db.systemSetting.update({ where: { key: "emergency" }, data: { value: before.value as object } });
    else await db.systemSetting.deleteMany({ where: { key: "emergency" } });
    await db.user.delete({ where: { id: user.id } });
  });

  it("dedupes by fingerprint, keeps the higher severity and reopens after resolve", async () => {
    await raiseAlert({ fingerprint: fp, severity: "warning", category: "rpc", title: "slow" });
    await raiseAlert({ fingerprint: fp, severity: "critical", category: "rpc", title: "down" });
    await raiseAlert({ fingerprint: fp, severity: "warning", category: "rpc", title: "slow again" });
    let row = await db.opsAlert.findUniqueOrThrow({ where: { fingerprint: fp } });
    expect(row).toMatchObject({ count: 3, severity: "critical", status: "open" });
    await clearAlert(fp);
    row = await db.opsAlert.findUniqueOrThrow({ where: { fingerprint: fp } });
    expect(row.status).toBe("resolved");
    await raiseAlert({ fingerprint: fp, severity: "warning", category: "rpc", title: "back" });
    row = await db.opsAlert.findUniqueOrThrow({ where: { fingerprint: fp } });
    expect(row).toMatchObject({ count: 1, severity: "warning", status: "open", resolvedAt: null });
  });

  it("chains new audit entries and refuses to delete or rewrite them", async () => {
    await audit({ action: "test.ops.chain", category: "security", severity: "info", actorId: user.id });
    const e = await db.auditLog.findFirstOrThrow({ where: { actorId: user.id, action: "test.ops.chain" } });
    expect(e.seq).toBeGreaterThan(0);
    expect(e.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(e.actorRef).toBe(user.id);
    await expect(db.auditLog.delete({ where: { id: e.id } })).rejects.toThrow(/append-only/i);
    await expect(db.auditLog.update({ where: { id: e.id }, data: { action: "test.forged" } })).rejects.toThrow(/append-only/i);
    // Erasing personal links is allowed, and the chain still verifies (actorRef is what is hashed).
    await db.auditLog.update({ where: { id: e.id }, data: { ipAddress: null } });
    const v = await verifyAuditChain();
    expect(v).toMatchObject({ ok: true, firstBreak: null });
    expect(v.rows).toBeGreaterThan(0);
  });

  it("refuses paused actions and lets them through after resume", async () => {
    await em.setSwitch("uploads", true, user.id, "integration test");
    em.__resetEmergencyCache();
    await expect(em.assertNotPaused("uploads")).rejects.toMatchObject({ status: 503 });
    await expect(em.assertNotPaused("trading")).resolves.toBeUndefined();
    await em.setSwitch("uploads", false, user.id);
    em.__resetEmergencyCache();
    await expect(em.assertNotPaused("uploads")).resolves.toBeUndefined();
  });
});
