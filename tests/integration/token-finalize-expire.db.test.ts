/**
 * F-02: a status poll that read the creation before another caller confirmed it, and then finds the transaction still
 * "pending" (an RPC node behind), must not mark the confirmed creation EXPIRED. Only a creation still SUBMITTED, with
 * the same signature, may expire. The chain check is mocked.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

vi.mock("@/lib/solana/verify-token", () => ({ verifyTokenCreation: vi.fn(async () => ({ status: "pending" })) }));
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => {}) }));
vi.mock("@/lib/server/audit", () => ({ audit: vi.fn(async () => {}) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("token creation: expiry never overwrites a final status", async () => {
  const { db } = await import("@/lib/server/db");
  const { finalizeCreation } = await import("@/lib/server/token-creations");
  const users: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: users } } }); });

  async function stale(status: "CONFIRMED" | "FAILED" | "SUBMITTED", signature?: string) {
    const user = await db.user.create({ data: {} });
    users.push(user.id);
    const mint = Keypair.generate().publicKey.toBase58();
    const meta = await db.tokenMetadata.create({ data: { name: "Exp", symbol: "EXP" } });
    const c = await db.tokenCreation.create({ data: {
      userId: user.id, network: "devnet", program: "SPL_TOKEN", wallet: Keypair.generate().publicKey.toBase58(), mint, decimals: 6,
      totalSupply: "1000000", initialMint: "1000000", feeLamports: 0n, metadataId: meta.id, status: "SUBMITTED", signature: `sig-${mint}`,
    } });
    // The snapshot a slow poll holds: SUBMITTED, last touched 10 minutes ago.
    const snapshot = { ...c, updatedAt: new Date(Date.now() - 10 * 60_000) };
    if (status !== "SUBMITTED" || signature) await db.tokenCreation.update({ where: { id: c.id }, data: { status, ...(signature ? { signature } : {}) } });
    return snapshot;
  }

  it("a confirmed creation stays confirmed", async () => {
    const snap = await stale("CONFIRMED");
    expect((await finalizeCreation(snap)).status).toBe("CONFIRMED");
    expect((await db.tokenCreation.findUniqueOrThrow({ where: { id: snap.id } })).status).toBe("CONFIRMED");
  });
  it("a failed creation stays failed", async () => {
    const snap = await stale("FAILED");
    expect((await finalizeCreation(snap)).status).toBe("FAILED");
  });
  it("a creation re-submitted with a new signature is not expired by the old one", async () => {
    const snap = await stale("SUBMITTED", "a-newer-signature");
    const r = await finalizeCreation(snap);
    expect(r.status).toBe("SUBMITTED");
    expect(r.signature).toBe("a-newer-signature");
  });
  it("a creation still submitted with that signature does expire", async () => {
    const snap = await stale("SUBMITTED");
    const r = await finalizeCreation(snap);
    expect(r.status).toBe("EXPIRED");
    expect(r.error).toBe("Transaction was not found on-chain");
  });
});
