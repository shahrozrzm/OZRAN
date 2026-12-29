/**
 * The submit route and the status poll can finalize one token creation at the same moment. Only one may record it:
 * one token row, one fee receipt, one notification and one audit entry. The chain check is mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

const calls = vi.hoisted(() => ({ notify: 0, audit: 0 }));
vi.mock("@/lib/solana/verify-token", () => ({
  verifyTokenCreation: vi.fn(async () => {
    await new Promise((r) => setTimeout(r, 30)); // both callers are past the status check before either writes
    return { status: "confirmed", feeLamports: 5000, name: "Race", symbol: "RACE", blockTime: 1_765_000_000, platformFeePaid: 50_000_000n };
  }),
}));
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => { calls.notify++; }) }));
vi.mock("@/lib/server/audit", () => ({ audit: vi.fn(async () => { calls.audit++; }) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("token creation: finalized once", async () => {
  const { db } = await import("@/lib/server/db");
  const { finalizeCreation } = await import("@/lib/server/token-creations");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });

  it("two concurrent finalizations record the creation once", async () => {
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    const wallet = Keypair.generate().publicKey.toBase58();
    const mint = Keypair.generate().publicKey.toBase58();
    const meta = await db.tokenMetadata.create({ data: { name: "Race", symbol: "RACE" } });
    const c = await db.tokenCreation.create({ data: {
      userId: user.id, network: "devnet", program: "SPL_TOKEN", wallet, mint, decimals: 6, totalSupply: "1000000", initialMint: "1000000",
      feeLamports: 50_000_000n, feeTreasury: Keypair.generate().publicKey.toBase58(), metadataId: meta.id, status: "SUBMITTED", signature: `sig-${mint}`,
    } });
    const [a, b] = await Promise.all([finalizeCreation(c), finalizeCreation(c)]);
    expect(a.status).toBe("CONFIRMED");
    expect(b.status).toBe("CONFIRMED");
    expect(await db.token.count({ where: { mint } })).toBe(1);
    expect(await db.feeReceipt.count({ where: { creationId: c.id } })).toBe(1);
    expect(calls).toEqual({ notify: 1, audit: 1 });
    await db.feeReceipt.deleteMany({ where: { creationId: c.id } });
    await db.tokenCreation.delete({ where: { id: c.id } });
    await db.token.deleteMany({ where: { mint } });
  });
});
