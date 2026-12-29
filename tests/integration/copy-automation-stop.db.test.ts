/**
 * Regression (found by the live devnet executor run, 2026-12-10): when a run stops an automation (vault paused or
 * changed, Swig roles changed), the dispatcher must keep the "Stopped: …" reason instead of clearing it, so the user
 * sees why automation turned off. Against the real Postgres schema; the RPC is mocked, nothing touches a network.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_network: string, method: string) => {
    if (method === "getBalance") return { value: 1_000_000_000 };
    throw new Error(`unexpected RPC call in this test: ${method}`);
  }),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("copy automation stop reason", async () => {
  const { db } = await import("@/lib/server/db");
  const { runCopyAutomation } = await import("@/lib/swig/executor");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });

  it("keeps the reason when a run stops a vault automation", async () => {
    const exec = Keypair.generate();
    process.env.COPY_AUTOMATION_NETWORKS = "devnet";
    process.env.SWIG_EXECUTOR_KEY = JSON.stringify(Array.from(exec.secretKey));
    try {
      const user = await db.user.create({ data: {} });
      users.push(user.id);
      const k = () => Keypair.generate().publicKey.toBase58();
      // walletAddress is not the owner's vault PDA: the vault executor stops before any network call.
      const a = await db.copyAutomation.create({
        data: {
          userId: user.id, network: "devnet", kind: "VAULT", ownerWallet: k(), swigAddress: k(), walletAddress: k(), executor: exec.publicKey.toBase58(),
          dailyCapLamports: 50_000_000n, maxTradeLamports: 20_000_000n, enabled: true, enabledAt: new Date(), expiresAt: new Date(Date.now() + 86_400_000),
          lastError: "an older error",
        },
      });
      const r = await runCopyAutomation();
      expect(r).toMatchObject({ runs: [{ network: "devnet", automations: 1, sent: 0 }] });
      const after = await db.copyAutomation.findUniqueOrThrow({ where: { id: a.id } });
      expect(after.enabled).toBe(false);
      expect(after.lastError).toMatch(/^Stopped: /);
      expect(after.lastRunAt).not.toBeNull();
    } finally {
      delete process.env.COPY_AUTOMATION_NETWORKS;
      delete process.env.SWIG_EXECUTOR_KEY;
    }
  });
});
