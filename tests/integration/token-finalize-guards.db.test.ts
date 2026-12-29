/**
 * BUG-015: one transaction that creates two prepared mints and pays one platform fee must not confirm both. The first
 * creation gets the receipt; the second fails with a clear reason instead of breaking the receipt's unique key (which
 * left it SUBMITTED, with every status poll answering 500).
 *
 * BUG-017: the signature comes from the client. A failed check of a creation must never change another user's
 * transaction record, nor a confirmed one: user B submitting user A's signature turned A's record into FAILED.
 *
 * The chain check is mocked; the database is real.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { FORMER_SITE_HOSTS } from "@/lib/site-address";

const chain = vi.hoisted(() => ({ verdict: new Map<string, unknown>(), uris: [] as string[] }));
vi.mock("@/lib/solana/verify-token", () => ({
  verifyTokenCreation: vi.fn(async (sig: string, e: { wallet: string; uris: string[] }) => { chain.uris = e.uris; return chain.verdict.get(`${sig}:${e.wallet}`) ?? { status: "pending" }; }),
}));
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => {}) }));
vi.mock("@/lib/server/audit", () => ({ audit: vi.fn(async () => {}) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const k = () => Keypair.generate().publicKey.toBase58();
const sig = () => bs58.encode(Keypair.generate().secretKey);
const confirmed = { status: "confirmed", feeLamports: 5000, name: "Grd", symbol: "GRD", blockTime: 1_765_000_000, platformFeePaid: 50_000_000n };

describe.skipIf(!url)("token creation finalize guards", async () => {
  const { db } = await import("@/lib/server/db");
  const { finalizeCreation, metadataUri } = await import("@/lib/server/token-creations");
  const users: string[] = [];
  const mints: string[] = [];
  afterAll(async () => {
    await db.feeReceipt.deleteMany({ where: { userId: { in: users } } });
    await db.transaction.deleteMany({ where: { userId: { in: users } } });
    const metas = (await db.tokenCreation.findMany({ where: { userId: { in: users } }, select: { metadataId: true } })).map((c) => c.metadataId);
    await db.tokenCreation.deleteMany({ where: { userId: { in: users } } });
    await db.tokenMetadata.deleteMany({ where: { id: { in: metas } } });
    await db.token.deleteMany({ where: { mint: { in: mints } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });
  beforeEach(() => chain.verdict.clear());

  async function user() {
    const u = await db.user.create({ data: {} });
    users.push(u.id);
    return { id: u.id, wallet: k() };
  }
  async function submitted(u: { id: string; wallet: string }, signature: string, treasury = k()) {
    const mint = k();
    mints.push(mint);
    const meta = await db.tokenMetadata.create({ data: { name: "Grd", symbol: "GRD" } });
    return db.tokenCreation.create({ data: {
      userId: u.id, network: "devnet", program: "SPL_TOKEN", wallet: u.wallet, mint, decimals: 6, totalSupply: "1000000", initialMint: "1000000",
      feeLamports: 50_000_000n, feeTreasury: treasury, metadataId: meta.id, status: "SUBMITTED", signature,
    } });
  }

  it("a token signed just before the site's address changed is recognised by its former address", async () => {
    const a = await user();
    const s = sig();
    const c = await submitted(a, s);
    chain.verdict.set(`${s}:${a.wallet}`, confirmed);
    expect((await finalizeCreation(c)).status).toBe("CONFIRMED");
    expect(chain.uris).toEqual([metadataUri(c.metadataId), `https://${FORMER_SITE_HOSTS[0]}/api/tokens/metadata/${c.metadataId}`]);
  });

  it("BUG-015: one fee paid in one transaction confirms one creation; the other fails and the first stays intact", async () => {
    const a = await user();
    const s = sig(), treasury = k();
    const first = await submitted(a, s, treasury);
    const second = await submitted(a, s, treasury);
    chain.verdict.set(`${s}:${a.wallet}`, confirmed);

    expect((await finalizeCreation(first)).status).toBe("CONFIRMED");
    const r = await finalizeCreation(second);
    expect(r.status).toBe("FAILED");
    expect(r.error).toMatch(/already counted for another token creation/);
    expect(r.tokenId).toBeNull();

    expect(await db.feeReceipt.count({ where: { signature: s } })).toBe(1);
    expect((await db.feeReceipt.findFirstOrThrow({ where: { signature: s } })).creationId).toBe(first.id);
    expect(await db.tokenCreation.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ status: "CONFIRMED" });
    // The transaction record of the confirmed creation is not turned into a failure.
    expect(await db.transaction.findUniqueOrThrow({ where: { signature_network: { signature: s, network: "devnet" } } })).toMatchObject({ status: "CONFIRMED", error: null, userId: a.id });
  });

  it("BUG-017: another user's signature fails the check and leaves that user's record untouched", async () => {
    const a = await user(), b = await user();
    const s = sig();
    const own = await submitted(a, s);
    chain.verdict.set(`${s}:${a.wallet}`, confirmed);
    expect((await finalizeCreation(own)).status).toBe("CONFIRMED");

    // B submits A's signature for B's own creation: not signed by B's wallet.
    const theft = await submitted(b, s);
    chain.verdict.set(`${s}:${b.wallet}`, { status: "failed", reason: "Transaction was not paid and signed by the creator wallet", foreign: true });
    expect((await finalizeCreation(theft)).status).toBe("FAILED");

    const rec = await db.transaction.findUniqueOrThrow({ where: { signature_network: { signature: s, network: "devnet" } } });
    expect(rec).toMatchObject({ userId: a.id, status: "CONFIRMED", error: null });
    expect(await db.transaction.count({ where: { userId: b.id } })).toBe(0);
  });

  it("BUG-017: B's foreign signature that A has not recorded yet creates no record for B", async () => {
    const b = await user();
    const s = sig();
    const theft = await submitted(b, s);
    chain.verdict.set(`${s}:${b.wallet}`, { status: "failed", reason: "Transaction was not paid and signed by the creator wallet", foreign: true });
    expect((await finalizeCreation(theft)).status).toBe("FAILED");
    expect(await db.transaction.count({ where: { signature: s } })).toBe(0);
  });

  it("BUG-017: even a failure not flagged as foreign never changes another user's record", async () => {
    const a = await user(), b = await user();
    const s = sig();
    chain.verdict.set(`${s}:${a.wallet}`, confirmed);
    expect((await finalizeCreation(await submitted(a, s))).status).toBe("CONFIRMED");
    chain.verdict.set(`${s}:${b.wallet}`, { status: "failed", reason: "Token metadata does not match" });
    expect((await finalizeCreation(await submitted(b, s))).status).toBe("FAILED");
    expect(await db.transaction.findUniqueOrThrow({ where: { signature_network: { signature: s, network: "devnet" } } })).toMatchObject({ userId: a.id, status: "CONFIRMED", error: null });
  });

  it("the user's own failed transaction is still recorded as FAILED", async () => {
    const a = await user();
    const s = sig();
    chain.verdict.set(`${s}:${a.wallet}`, { status: "failed", reason: "Transaction failed on-chain" });
    expect((await finalizeCreation(await submitted(a, s))).status).toBe("FAILED");
    expect(await db.transaction.findUniqueOrThrow({ where: { signature_network: { signature: s, network: "devnet" } } })).toMatchObject({ userId: a.id, status: "FAILED", error: "Transaction failed on-chain", kind: "token_create" });
  });
});
