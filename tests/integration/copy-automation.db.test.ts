/**
 * The executor's database guards, against the real Postgres schema (skipped when DATABASE_URL is not available):
 * an expired automation is switched off without any network call, and a signal can be claimed only once.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("copy automation database guards", async () => {
  const { db } = await import("@/lib/server/db");
  const { runCopyAutomation } = await import("@/lib/swig/executor");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });

  const make = async (expiresAt: Date) => {
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    const k = () => Keypair.generate().publicKey.toBase58();
    return db.copyAutomation.create({
      data: { userId: user.id, network: "devnet", ownerWallet: k(), swigAddress: k(), walletAddress: k(), executor: "", dailyCapLamports: 500_000_000n, maxTradeLamports: 100_000_000n, enabled: true, enabledAt: new Date(), expiresAt },
    });
  };

  it("switches off an expired automation and does nothing else", async () => {
    const exec = Keypair.generate();
    process.env.COPY_AUTOMATION_NETWORKS = "devnet";
    process.env.SWIG_EXECUTOR_KEY = JSON.stringify(Array.from(exec.secretKey));
    try {
      const a = await make(new Date(Date.now() - 1000));
      await db.copyAutomation.update({ where: { id: a.id }, data: { executor: exec.publicKey.toBase58() } });
      const r = await runCopyAutomation();
      expect(r).toEqual({ runs: [{ network: "devnet", automations: 0, sent: 0, skipped: 0, failed: 0, confirmed: 0 }] });
      const after = await db.copyAutomation.findUniqueOrThrow({ where: { id: a.id } });
      expect(after.enabled).toBe(false);
      expect(after.lastError).toMatch(/Expired/);
    } finally {
      delete process.env.COPY_AUTOMATION_NETWORKS;
      delete process.env.SWIG_EXECUTOR_KEY;
    }
  });

  it("is off without configuration", async () => expect(await runCopyAutomation()).toEqual({ off: true }));

  it("claims a leader signal at most once (replay guard)", async () => {
    const a = await make(new Date(Date.now() + 86_400_000));
    const row = { automationId: a.id, leader: "L", signalSignature: "sig-1", mint: "M" };
    await db.copyExecution.create({ data: row });
    await expect(db.copyExecution.create({ data: row })).rejects.toMatchObject({ code: "P2002" });
    expect(await db.copyExecution.count({ where: { automationId: a.id } })).toBe(1);
  });
});
